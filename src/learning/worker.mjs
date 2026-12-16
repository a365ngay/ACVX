import { parentPort, workerData } from 'node:worker_threads';
import { operate } from './store.mjs';
import { analyzeAny } from './agent.mjs';

try {
  let response=operate(workerData,workerData.op,workerData.body);
  if (response.job) {
    const {event,lease,parts,profile,runners=[profile]}=response.job;
    const controller=new AbortController();
    const abort=(mode)=>{ if (mode!=='history' || event.startsWith('history:')) controller.abort(); };
    parentPort.on('message',abort);
    let result, failure, usage, skipped;
    try {
      if (!response.settings.agentConsent) throw Error('Missing opt-in');
      ({result,usage,skipped}=await analyzeAny(parts,workerData.agents,runners,
        AbortSignal.any([controller.signal,AbortSignal.timeout(75000)])));
    } catch (error) {
      failure=controller.signal.aborted?'paused':error.name==='TimeoutError'?'timeout':
        error instanceof SyntaxError?'invalid-json':error.reason??'unavailable';
    } finally {
      parentPort.off('message',abort);
    }
    const sources=event.startsWith('history:') ? result?.indices?.map(i=>parts[i].event) : undefined;
    response=operate(workerData,'finishAI',{event,lease,result,failure,usage,skipped,sources});
  }
  parentPort.postMessage(response);
} catch (error) {
  parentPort.postMessage({ error: error.status ?? 503 });
}
