import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface TlsCertBundle {
  key: Buffer;
  cert: Buffer;
  caCert?: Buffer;
}

/**
 * Generates (and caches) an RFC-5280 & Apple iOS-compliant local Root CA + leaf TLS certificate.
 * Uses explicit OpenSSL config files so OpenSSL 3.x never duplicates X.509v3 extensions.
 */
export function ensureLocalTlsCert(certDir: string, hostIp: string): TlsCertBundle | null {
  try {
    mkdirSync(certDir, { recursive: true });
    const safeIp = hostIp.replace(/[^0-9a-fA-F.:_-]/g, '_');

    const caKeyPath = join(certDir, 'turo-docs-ca-v3.key');
    const caCertPath = join(certDir, 'turo-docs-ca-v3.crt');
    const keyPath = join(certDir, `scan-v3-${safeIp}.key`);
    const certPath = join(certDir, `scan-v3-${safeIp}.crt`);

    if (existsSync(keyPath) && existsSync(certPath) && existsSync(caCertPath)) {
      return {
        key: readFileSync(keyPath),
        cert: readFileSync(certPath),
        caCert: readFileSync(caCertPath),
      };
    }

    const tmpFiles: string[] = [];

    // 1. Generate clean Root CA with explicit minimal config (zero duplicate extensions)
    if (!existsSync(caKeyPath) || !existsSync(caCertPath)) {
      const caConfPath = join(certDir, 'ca-v3.cnf');
      tmpFiles.push(caConfPath);
      writeFileSync(
        caConfPath,
        [
          '[req]',
          'distinguished_name = dn',
          'x509_extensions = v3_ca',
          'prompt = no',
          '',
          '[dn]',
          'CN = Turo Docs Local CA',
          'O = Turo Docs',
          '',
          '[v3_ca]',
          'subjectKeyIdentifier = hash',
          'authorityKeyIdentifier = keyid:always,issuer',
          'basicConstraints = critical, CA:TRUE',
          'keyUsage = critical, digitalSignature, cRLSign, keyCertSign',
        ].join('\n'),
        'utf-8'
      );

      execFileSync(
        'openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-sha256',
          '-days',
          '825',
          '-config',
          caConfPath,
          '-keyout',
          caKeyPath,
          '-out',
          caCertPath,
        ],
        { stdio: 'pipe', timeout: 10000 }
      );
    }

    // 2. Generate leaf key + CSR with explicit minimal config
    const csrPath = join(certDir, `scan-v3-${safeIp}.csr`);
    const csrConfPath = join(certDir, `scan-v3-${safeIp}-csr.cnf`);
    const extPath = join(certDir, `scan-v3-${safeIp}.ext`);
    tmpFiles.push(csrPath, csrConfPath, extPath);

    const isIpv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostIp);
    const san = isIpv4
      ? `IP:${hostIp},IP:127.0.0.1,DNS:localhost`
      : `DNS:${hostIp},IP:127.0.0.1,DNS:localhost`;

    writeFileSync(
      csrConfPath,
      [
        '[req]',
        'distinguished_name = dn',
        'prompt = no',
        '',
        '[dn]',
        `CN = ${hostIp}`,
        'O = Turo Docs',
      ].join('\n'),
      'utf-8'
    );

    execFileSync(
      'openssl',
      [
        'req',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-config',
        csrConfPath,
        '-keyout',
        keyPath,
        '-out',
        csrPath,
      ],
      { stdio: 'pipe', timeout: 10000 }
    );

    writeFileSync(
      extPath,
      [
        'subjectKeyIdentifier = hash',
        'authorityKeyIdentifier = keyid,issuer',
        'basicConstraints = critical, CA:FALSE',
        'keyUsage = critical, digitalSignature, keyEncipherment',
        'extendedKeyUsage = serverAuth',
        `subjectAltName = ${san}`,
      ].join('\n'),
      'utf-8'
    );

    // 3. Sign leaf cert with CA (365 days <= Apple's 398-day max)
    execFileSync(
      'openssl',
      [
        'x509',
        '-req',
        '-in',
        csrPath,
        '-CA',
        caCertPath,
        '-CAkey',
        caKeyPath,
        '-CAcreateserial',
        '-out',
        certPath,
        '-days',
        '365',
        '-sha256',
        '-extfile',
        extPath,
      ],
      { stdio: 'pipe', timeout: 10000 }
    );

    for (const tmp of tmpFiles) {
      if (existsSync(tmp)) {
        try {
          unlinkSync(tmp);
        } catch {
          // ignore
        }
      }
    }

    if (existsSync(keyPath) && existsSync(certPath)) {
      return {
        key: readFileSync(keyPath),
        cert: readFileSync(certPath),
        caCert: existsSync(caCertPath) ? readFileSync(caCertPath) : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}
