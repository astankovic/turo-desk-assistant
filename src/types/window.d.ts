import type React from 'react';
import type { TuroDocsAPI } from '@shared/types';

declare global {
  interface Window {
    turoDocs: TuroDocsAPI;
  }

  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          src?: string;
          partition?: string;
          allowpopups?: boolean;
          preload?: string;
          useragent?: string;
        },
        HTMLElement
      >;
    }
  }
}

export {};
