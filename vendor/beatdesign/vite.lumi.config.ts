import {defineConfig} from 'vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {resolve} from 'node:path';
export default defineConfig({
 root:resolve('src/lumi'),base:'./',
 resolve:{alias:[
  {find:'@/config/generation-providers',replacement:resolve('src/lumi/browser-generation-providers.ts')},
  {find:'@lumi/tokens',replacement:process.env.LUMI_CANVAS_TOKENS ?? resolve('src/lumi/embed.css')},
  {find:'@',replacement:resolve('src')},
 ]},
 plugins:[{
  name:'lumi-owned-static-assets',
  transform(code,id){
   if(!id.endsWith('/studio-start-here.tsx')&&!id.endsWith('/model-icons.ts'))return;
   return code.replace(/(['"])\/(app\/create-thumb-[\w-]+\.webp|model-icons\/[\w-]+\.svg)\1/g,(_match,_quote,file)=>`new URL('../../../public/${file}', import.meta.url).href`);
  },
 },tailwindcss(),react()],
 build:{outDir:process.env.LUMI_CANVAS_BUILD_DIR,emptyOutDir:false,sourcemap:true,chunkSizeWarningLimit:1500},
});
