// Browser metadata only. No provider implementation, credentials or Node code.
import type {GenerationProviderRegistrar} from '@/core/generation-providers/contracts';
import {BEATAPI_MODEL_BINDINGS} from '@/core/generation-providers/beatapi-model-bindings';
export const ACTIVE_GENERATION_PROVIDER_ID='lumi-workflow';
export function registerProjectGenerationProviders(register:GenerationProviderRegistrar){
 register({id:'lumi-workflow',label:'噜咪工作台 · 对话报价确认',supports:['image','video','audio','analysis'],modelBindings:BEATAPI_MODEL_BINDINGS.map(([modelId,effectId,uploadPath,imageBucketName])=>({modelId,effectId,uploadPath,imageBucketName,upstreamModelId:modelId})),createAdapter:()=>{throw new Error('LUMI_WORKFLOW_REQUIRED');},validateInput:()=>{throw new Error('LUMI_WORKFLOW_REQUIRED');},assertConfigured:async()=>{throw new Error('LUMI_WORKFLOW_REQUIRED');}});
}
