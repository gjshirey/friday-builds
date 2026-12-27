import { defineConfig, type Plugin } from 'vite';

/**
 * Inlines CSS into <head> and JS at the end of <body> as a classic non-module
 * script so `dist/index.html` opens cleanly over `file://` in Edge/Chrome when
 * launched by Friday Builds without hitting `file://` ES-module CORS blocks.
 */
function fileProtocolSingleFile(): Plugin {
  return {
    name: 'friday-builds-file-singlefile',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const htmlAsset = Object.values(bundle).find(
        (item) => item.type === 'asset' && item.fileName.endsWith('.html'),
      );
      if (!htmlAsset || htmlAsset.type !== 'asset') return;

      let html = String(htmlAsset.source);
      const inlineScripts: string[] = [];

      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (chunk.type === 'chunk' && chunk.isEntry) {
          const escaped = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const scriptTag = new RegExp(`<script[^>]*src="\\.?\\/?${escaped}"[^>]*><\\/script>`, 'i');
          html = html.replace(scriptTag, '');
          inlineScripts.push(`<script>${chunk.code.replace(/<\/script/gi, '<\\/script')}</script>`);
          delete bundle[fileName];
        } else if (chunk.type === 'asset' && fileName.endsWith('.css')) {
          const escaped = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const linkTag = new RegExp(`<link[^>]*href="\\.?\\/?${escaped}"[^>]*\\/?>`, 'i');
          html = html.replace(linkTag, () => `<style>${String(chunk.source)}</style>`);
          delete bundle[fileName];
        }
      }

      if (inlineScripts.length > 0) {
        html = html.replace('</body>', () => `${inlineScripts.join('\n')}\n</body>`);
      }
      htmlAsset.source = html;
    },
  };
}

// Single-file IIFE build ensures dist/index.html launches cleanly over file:// from Friday Builds.
export default defineConfig({
  base: './',
  css: {
    postcss: {
      plugins: [],
    },
  },
  plugins: [fileProtocolSingleFile()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
      },
    },
  },
  server: {
    port: 5174,
  },
});
