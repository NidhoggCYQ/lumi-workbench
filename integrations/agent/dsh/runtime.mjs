import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {mkdirSync,writeFileSync,copyFileSync,readFileSync} from 'node:fs';
import path from 'node:path';import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
export async function createIsolatedHarness({dependencyRoot,home,workspace,onToolRead}){
 const anchor=path.join(dependencyRoot,'package.json'),req=createRequire(anchor);
 const {DeepSeekHarness}=await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-sdk-client')).href);
 const profileDir=path.join(home,'profiles/lumi-m0');
 for(const p of [home,workspace,profileDir,path.join(home,'tmp'),path.join(home,'appdata'),path.join(home,'localappdata')])mkdirSync(p,{recursive:true});
 const expected=readFileSync(path.join(here,'profile.cordis.yml'),'utf8').replace('__LUMI_MOCK_PLUGIN__',pathToFileURL(path.join(here,'mock-model.mjs')).href).replace('__LUMI_HOST_PLUGIN__',pathToFileURL(path.join(here,'host-server.mjs')).href).replace('__LUMI_TOOLS_PLUGIN__',pathToFileURL(path.join(here,'business-tools.mjs')).href);
 writeFileSync(path.join(profileDir,'package.json'),JSON.stringify({name:'lumi-m0-profile',private:true,version:'1.0.0',dsh:{profile:{bundles:[]}}}));
 writeFileSync(path.join(profileDir,'cordis.patch.yml'),expected);
 const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,PATH:path.dirname(process.execPath),
  USERPROFILE:home,HOME:home,APPDATA:path.join(home,'appdata'),LOCALAPPDATA:path.join(home,'localappdata'),TEMP:path.join(home,'tmp'),TMP:path.join(home,'tmp'),
  DSH_HOME:home,DSH_TELEMETRY_DISABLED:'1',DSH_AGENTS_HOME:path.join(home,'agents'),
  LUMI_DSH_DEPENDENCY_ANCHOR:anchor,LUMI_MOCK_PLUGIN:pathToFileURL(path.join(here,'mock-model.mjs')).href};
 const harness=new DeepSeekHarness({dshBin:path.join(here,'restricted-entry.mjs'),profile:'lumi-m0',dshHome:home,processCwd:workspace,cwd:workspace,env,provider:'lumi-local',model:'fake-text-v1',maxTokens:1000,approvalRequests:true,initializeTimeoutMs:20000,requestTimeoutMs:20000});
 harness.client.start();harness.client.onRequest(async(method,params)=>{if(method==='approval/request')return{outcome:'rejected'};if(method==='lumi/tool.read'&&onToolRead)return onToolRead(params);throw new Error('UNSUPPORTED_RUNTIME_REQUEST');});
 const startupClient=harness.client;try{await harness.start();return harness;}catch(error){writeFileSync(path.join(home,'startup-error.log'),(startupClient.stderrTail??[]).join('\n'));await harness.close();throw error;}
}
