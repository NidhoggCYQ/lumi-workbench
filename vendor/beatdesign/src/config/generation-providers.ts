import { createServerOnlyFn } from '@tanstack/react-start';
import type { GenerationProviderRegistrar } from '@/core/generation-providers/contracts';
import { BEATAPI_MODEL_BINDINGS } from '@/core/generation-providers/beatapi-model-bindings';
import { validateBeatApiTaskInput } from '@/core/adapters/beatapi-adapter';
import { BaseAdapter, type GenerationResult } from '@/core/adapters/base-adapter';
// Lumi M0 deliberately has no paid provider. Integration is blocked until the
// single workflow bridge and trusted approval contract pass acceptance.
class LumiGate extends BaseAdapter {
 async createGeneration(_input: unknown): Promise<GenerationResult> { throw new Error('LUMI_WORKFLOW_REQUIRED'); }
 async checkStatus(_id: string): Promise<GenerationResult> { throw new Error('LUMI_WORKFLOW_REQUIRED'); }
}
export const ACTIVE_GENERATION_PROVIDER_ID = 'lumi-workflow';
export function registerProjectGenerationProviders(register: GenerationProviderRegistrar) {
 register({id:'lumi-workflow',label:'噜咪任务服务 · M0 未接通',supports:['image','video','audio','analysis'],modelBindings:BEATAPI_MODEL_BINDINGS.map(([modelId,effectId,uploadPath,imageBucketName])=>({modelId,effectId,uploadPath,imageBucketName,upstreamModelId:modelId})),createAdapter:effect=>new LumiGate(effect),validateInput:createServerOnlyFn((effect,input)=>{validateBeatApiTaskInput({effectType:effect.type,model:effect.model,input});}),assertConfigured:async()=>{throw new Error('LUMI_WORKFLOW_REQUIRED');}});
}
