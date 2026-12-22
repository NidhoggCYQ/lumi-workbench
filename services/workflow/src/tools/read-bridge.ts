import { PlanSource, ProductionPlanInput, type ProductionPlan } from '../../../../packages/contracts/src/production-plan.js';
import { MediaAgentCommand } from '../../../../packages/contracts/src/media.js';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import type { Ledger } from '../db/client.js';
import type { materialLibrary } from '../materials.js';
import { WorkspaceId } from '../../../../packages/contracts/src/workspace.js';
import { planSources } from '../../../../packages/contracts/src/project-library.js';
import { summarizeWorkflowForAi, type WorkflowGraph } from '../../../../packages/contracts/src/workflow-graph.js';
import { QuoteArgs, ConfirmArgs, StatusArgs, type ProductionService } from '../production/service.js';
import { VideoJobId } from '../../../../packages/contracts/src/video-qc.js';
import { VideoCover, VideoTitle } from '../../../../packages/contracts/src/video-publishing.js';

const names = [
  'lumi_project_read',
  'lumi_context_read',
  'lumi_assets_search',
  'lumi_batch_query',
  'lumi_media_command',
  'lumi_story_draft',
  'lumi_video_models',
  'lumi_quote_create',
  'lumi_quote_confirm',
  'lumi_video_status',
  'lumi_video_qc',
  'lumi_video_title_set',
  'lumi_video_cover_set',
] as const;
const Request = z.strictObject({ sessionId: WorkspaceId, callId: z.string().min(1).max(200), tool: z.enum(names), args: z.unknown() });
const argumentsByTool = {
  lumi_media_command: MediaAgentCommand,
  lumi_story_draft: ProductionPlanInput,
  lumi_project_read: z.strictObject({}),
  lumi_context_read: z.strictObject({
    storyId: WorkspaceId,
    expectedSha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
  }),
  lumi_assets_search: z.strictObject({ roleId: z.string().min(1).max(40).optional() }),
  lumi_batch_query: z.strictObject({
    batchId: WorkspaceId.optional(),
    before: z.number().int().positive().safe().optional(),
    limit: z.number().int().min(1).max(100).optional(),
  }),
  lumi_video_models: z.strictObject({}),
  lumi_quote_create: QuoteArgs,
  lumi_quote_confirm: ConfirmArgs,
  lumi_video_status: StatusArgs,
  lumi_video_qc: VideoJobId,
  lumi_video_title_set: VideoTitle,
  lumi_video_cover_set: VideoCover,
};
export type ActiveToolScope = { projectId: string; id: string; assistantId: string; sessionId: string };
export type MediaToolAccess = {
  lookup: (projectId: string) => Promise<unknown>;
  apply: (scope: Readonly<ActiveToolScope>, command: unknown) => Promise<unknown>;
};
export function readBridge(
  ledger: Ledger,
  library: ReturnType<typeof materialLibrary>,
  media?: MediaToolAccess,
  production?: () => ProductionService,
) {
  const active = new Map<string, Readonly<ActiveToolScope>>();
  const latest = new Map<string, Promise<unknown>>();
  function bind(scope: ActiveToolScope) {
    if (active.has(scope.sessionId)) throw new Error('TOOL_SESSION_ALREADY_ACTIVE');
    active.set(scope.sessionId, Object.freeze({ ...scope }));
    return async () => {
      // Stop accepting callbacks before waiting for the current read to settle.
      active.delete(scope.sessionId);
      await latest.get(scope.sessionId)?.catch(() => undefined);
      latest.delete(scope.sessionId);
    };
  }
  async function run(input: unknown) {
    const parsed = Request.safeParse(input);
    if (!parsed.success) throw new Error('TOOL_REQUEST_DENIED');
    const request = parsed.data,
      scope = active.get(request.sessionId);
    if (!scope) throw new Error('TOOL_SCOPE_INACTIVE');
    const validated = argumentsByTool[request.tool].safeParse(request.args);
    if (!validated.success) throw new Error('TOOL_ARGUMENTS_DENIED');
    const chat = await ledger.call('workspace.getChat', { projectId: scope.projectId, id: scope.id });
    if (chat.sessionId !== request.sessionId) throw new Error('TOOL_SCOPE_MISMATCH');
    const traceId = randomUUID();
    await ledger.call('workspace.toolStart', { ...scope, traceId, callId: request.callId, tool: request.tool });
    try {
      let data: unknown,
        label: string,
        sourceSha256: string | null = null;
      if (request.tool === 'lumi_project_read') {
        const project = await ledger.call('workspace.project', { projectId: scope.projectId });
        const workflow = await ledger.call<{ graph: WorkflowGraph; customized: boolean }>('custom.getWorkflow', {
          projectId: scope.projectId,
        });
        const allMaterials = library.list(scope.projectId);
        data = {
          project: { id: project.id, name: project.name },
          chatId: scope.id,
          boundBatchId: chat.boundBatchId,
          bindingRevision: chat.bindingRevision,
          mediaDocument: media ? await media.lookup(scope.projectId) : null,
          confirmedSettings: null,
          confirmedSettingsStatus: 'NOT_IMPLEMENTED',
          ruleRefs: allMaterials.filter((item) => item.kind !== 'image'),
          roleRefs: allMaterials
            .filter((item) => item.kind === 'image')
            .map((item) => ({ ...item, requirements: library.get(item.id, scope.projectId).text })),
          workflowCustomized: workflow.customized,
          workflowSteps: summarizeWorkflowForAi(workflow.graph),
          production: false,
        };
        label = `已读取当前项目、${allMaterials.filter((item) => item.kind === 'story').length} 套剧情与角色要求版本`;
      } else if (request.tool === 'lumi_context_read') {
        const args = argumentsByTool.lumi_context_read.parse(request.args),
          item = library.get(args.storyId, scope.projectId);
        if (args.expectedSha256 && args.expectedSha256 !== item.sha256) throw new Error('CONTEXT_VERSION_CHANGED');
        data = {
          ...item,
          ...(item.kind === 'image' ? { requirements: item.text } : {}),
          contentKind: 'reference-data',
          complete: true,
          adoptedForProduction: false,
        };
        sourceSha256 = item.sha256;
        label = '已读取「' + item.title + '」' + (item.kind === 'image' ? '角色要求' : '全文');
      } else if (request.tool === 'lumi_assets_search') {
        const args = argumentsByTool.lumi_assets_search.parse(request.args);
        const items = library
          .list(scope.projectId)
          .filter((item) => item.kind === 'image' && (!args.roleId || args.roleId === item.id))
          .map((item) => ({ ...item, requirements: library.get(item.id, scope.projectId).text }));
        data = { items, channelBound: false, uploads: 0 };
        label = '已核对 ' + items.length + ' 份角色参考文件与最新要求';
      } else if (request.tool === 'lumi_story_draft') {
        const plan = ProductionPlanInput.parse(request.args);
        const sources = planSources(scope.projectId, plan.storyId).map((id) => {
          const { title, kind, version, sha256 } = library.get(id, scope.projectId);
          return PlanSource.parse({ id, title, kind, version, sha256 });
        });
        data = await ledger.call<ProductionPlan>('workspace.saveProductionPlan', { ...scope, plan, sources });
        sourceSha256 = sources[0]!.sha256;
        label = '已保存制作方案，等待确认';
      } else if (request.tool === 'lumi_video_models') {
        if (!production) throw new Error('VIDEO_TOOLS_NOT_AVAILABLE');
        data = { models: await production().models() };
        label = '已读取可用视频模型与价目表';
      } else if (request.tool === 'lumi_quote_create') {
        if (!production) throw new Error('VIDEO_TOOLS_NOT_AVAILABLE');
        data = await production().quote(scope, validated.data);
        label = '已生成报价，等待用户在对话里确认';
      } else if (request.tool === 'lumi_quote_confirm') {
        if (!production) throw new Error('VIDEO_TOOLS_NOT_AVAILABLE');
        data = await production().confirm(scope, chat as { messages: { id: string; role: string; text: string }[] }, validated.data);
        label = '用户已在对话里确认，开始提交生成';
      } else if (request.tool === 'lumi_video_status') {
        if (!production) throw new Error('VIDEO_TOOLS_NOT_AVAILABLE');
        data = { quotes: await production().status(scope, validated.data) };
        label = '已查询生成进度';
      } else if (request.tool === 'lumi_video_qc') {
        if (!production) throw new Error('VIDEO_TOOLS_NOT_AVAILABLE');
        data = await production().readQc(scope, validated.data);
        label = '已查询成片质检';
      } else if (request.tool === 'lumi_video_title_set' || request.tool === 'lumi_video_cover_set') {
        if (!production) throw new Error('VIDEO_TOOLS_NOT_AVAILABLE');
        if (request.tool === 'lumi_video_title_set') {
          data = await production().setTitle(validated.data, scope);
          label = '已核对发布标题';
        } else {
          data = await production().setCover(validated.data, scope);
          label = '封面截取已排队';
        }
      } else if (request.tool === 'lumi_media_command') {
        if (!media) throw new Error('MEDIA_TOOL_NOT_AVAILABLE');
        data = await media.apply(scope, validated.data);
        label = '画布修改已保存，未提交视频生成';
      } else {
        const args = argumentsByTool.lumi_batch_query.parse(request.args),
          id = args.batchId ?? chat.boundBatchId;
        if (!id) {
          const page = await ledger.call('projectCandidates', { projectId: scope.projectId, before: args.before, limit: args.limit });
          data = {
            status: page.candidates.length ? 'NEEDS_SELECTION' : args.before ? 'END_OF_LIST' : 'NOT_FOUND',
            ...page,
            automaticCreation: false,
          };
          label = page.candidates.length
            ? '原批次需要明确选择'
            : args.before
              ? '候选列表已读完，未新建任务'
              : '当前项目没有原批次，未新建任务';
        } else {
          const detail = await ledger.call('describeBatch', { batchId: id });
          if (detail.batch.projectId !== scope.projectId) throw new Error('BATCH_NOT_IN_PROJECT');
          data = {
            batchId: id,
            reviewHash: detail.batch.reviewHash,
            generation: detail.attempt?.state ?? 'DRAFT',
            attemptId: detail.attempt?.id ?? null,
            providerTaskId: detail.attempt?.providerTaskId ?? null,
            storage: detail.result?.metadata ? 'SAVED' : 'NOT_RECEIVED',
            resultRecorded: Boolean(detail.result),
            review: detail.result?.review ?? 'NOT_CHECKED',
            delivery: detail.result?.archivedAt ? 'DELIVERED' : 'NOT_DELIVERED',
            quote: detail.quote,
            approval: detail.approval,
            automaticResubmission: false,
            production: false,
          };
          label = '已核对原批次，未重新提交';
        }
      }
      const trace = await ledger.call('workspace.toolFinish', { ...scope, traceId, status: 'SUCCEEDED', label, sourceSha256, code: null });
      return {
        ok: true,
        data,
        receipt: {
          traceId,
          tool: request.tool,
          projectId: scope.projectId,
          chatId: scope.id,
          completedAt: trace.completedAt,
          sourceSha256,
        },
        authority:
          request.tool === 'lumi_media_command'
            ? 'LOCAL_MEDIA_WRITE_NO_GENERATION'
            : request.tool === 'lumi_story_draft'
              ? 'DRAFT_ONLY_NO_APPROVAL'
              : request.tool === 'lumi_quote_create'
                ? 'QUOTE_ONLY_AWAITING_USER_CONFIRMATION'
                : request.tool === 'lumi_quote_confirm'
                  ? 'USER_CONFIRMED_IN_CHAT'
                  : request.tool === 'lumi_video_title_set' || request.tool === 'lumi_video_cover_set'
                    ? 'LOCAL_PUBLISH_METADATA_WRITE'
                    : 'READ_ONLY_REFERENCE_DATA',
      };
    } catch (error) {
      const raw = error instanceof Error ? error.message : '';
      const code = /^[A-Z][A-Z0-9_]{2,80}$/.test(raw) ? raw : 'TOOL_READ_FAILED';
      await ledger.call('workspace.toolFinish', {
        ...scope,
        traceId,
        status: 'FAILED',
        label:
          request.tool === 'lumi_media_command'
            ? '画布修改未完成'
            : request.tool === 'lumi_story_draft'
              ? '制作方案保存未完成'
              : request.tool === 'lumi_quote_create'
                ? '报价未完成'
                : request.tool === 'lumi_quote_confirm'
                  ? '确认未通过，未提交生成'
                  : '读取未完成',
        sourceSha256: null,
        code,
      });
      throw new Error(code);
    }
  }
  return {
    bind,
    /** The project/chat a session is currently running a turn for (used to attribute model usage). */
    scopeOf: (sessionId: string): ActiveToolScope | undefined => active.get(sessionId),
    dispatch: (input: unknown) => {
      const parsed = Request.safeParse(input);
      if (!parsed.success) return Promise.reject(new Error('TOOL_REQUEST_DENIED'));
      const sessionId = parsed.data.sessionId;
      // Serialized per session; separate chats remain independent.
      if (!active.has(sessionId)) return Promise.reject(new Error('TOOL_SCOPE_INACTIVE'));
      const call = (latest.get(sessionId) ?? Promise.resolve()).catch(() => undefined).then(() => run(input));
      latest.set(sessionId, call);
      return call;
    },
  };
}
