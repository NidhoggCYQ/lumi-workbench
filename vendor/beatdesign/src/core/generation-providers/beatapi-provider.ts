import { createServerOnlyFn } from '@tanstack/react-start';
import {
  BeatApiAdapter,
  validateBeatApiTaskInput,
} from '@/core/adapters/beatapi-adapter';
import { getConfig } from '@/modules/config/service';

import type { GenerationProviderDefinition } from './contracts';

export const BEATAPI_PROVIDER_ID = 'beatapi';

export { BEATAPI_MODEL_BINDINGS } from './beatapi-model-bindings';
import { BEATAPI_MODEL_BINDINGS } from './beatapi-model-bindings';

export const beatApiGenerationProvider: GenerationProviderDefinition = {
  id: BEATAPI_PROVIDER_ID,
  label: 'BeatAPI',
  supports: ['image', 'video', 'analysis'],
  modelBindings: BEATAPI_MODEL_BINDINGS.map(
    ([modelId, effectId, uploadPath, imageBucketName]) => ({
      modelId,
      effectId,
      upstreamModelId: modelId,
      uploadPath,
      imageBucketName,
    })
  ),
  createAdapter: createServerOnlyFn((effect) => new BeatApiAdapter(effect)),
  assertConfigured: createServerOnlyFn(async () => {
    if (!(await getConfig('BEATAPI_API_KEY'))) {
      throw new Error('Connect a BeatAPI API key before generating.');
    }
  }),
  validateInput: createServerOnlyFn((effect, input) => {
    validateBeatApiTaskInput({
      effectType: effect.type,
      model: effect.model,
      input,
    });
  }),
};
