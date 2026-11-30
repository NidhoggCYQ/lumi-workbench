import {contextBridge,ipcRenderer} from 'electron';
const allowed=['mediaOpen','mediaInspect','mediaSave','mediaPause','mediaResume','mediaHeartbeat','mediaReceipt','mediaClose','overview','createProject','newChat','getChat','saveDraft','bindBatch','chat','materials','material','inspectBatch','confirmProductionPlan','renewSimulationQuote','demoDraft','approveDemo','reconcileDemo','receiveSimulationResult','previewSimulationResult','reviewSimulationResult','archiveSimulationResult','paths','aiSettings','saveAiSettings','setAiKey','aiTest','aiUsage','videoSettings','saveVideoSettings','setVideoKey','videoJobs','revealVideo','externalAccess',
  'videoAttachTask', 'videoMarkNotCreated', 'videoSetTitle', 'videoSetCover', 'videoReview', 'videoReviewRecord', 'videoPublishAccounts', 'videoSaveAccounts', 'videoCanvasQuote', 'videoCanvasResults',
  'backgroundSettings', 'saveBackgroundSettings',
  'softwareUpdateStatus', 'softwareUpdateCheck', 'softwareUpdateInstall', 'softwareUpdateLater',
] as const;
contextBridge.exposeInMainWorld('lumi',{call:(method:string,params:unknown={})=>{if(!allowed.includes(method as typeof allowed[number]))return Promise.reject(new Error('IPC_METHOD_DENIED'));return ipcRenderer.invoke('lumi:command',method,params);}});
