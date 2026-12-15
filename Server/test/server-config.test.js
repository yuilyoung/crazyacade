import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchServerConfig } from '../public/server-config.js';

test('startup and reconnect each request relative public config with a fresh 5s no-store deadline',async()=>{
  const defaults={allowDevGuests:false,supabaseUrl:'',supabaseAnonKey:''};
  const enabled={allowDevGuests:true,supabaseUrl:'',supabaseAnonKey:''};
  const calls=[],signals=[];
  const options={
    fetchImpl:async(url,init)=>{
      calls.push({url,...init});
      return {ok:true,json:async()=>calls.length===1?defaults:enabled};
    },
    signalAfter(ms) {
      assert.equal(ms,5000);
      const signal=new AbortController().signal;
      signals.push(signal);
      return signal;
    }
  };
  assert.strictEqual(await fetchServerConfig(options),defaults);
  assert.strictEqual(await fetchServerConfig(options),enabled);
  assert.deepEqual(calls,signals.map(signal=>({url:'/api/config',cache:'no-store',signal})));
  assert.notStrictEqual(signals[0],signals[1]);
});

test('rejections still reach the caller, and HTTP failures do not consume or accept the body',async()=>{
  let parsed=false;
  const noConfig=async()=>({ok:false,json:async()=>{parsed=true;}});
  await assert.rejects(fetchServerConfig({fetchImpl:noConfig}),/config unavailable/);
  assert.equal(parsed,false);
  const malformed=new SyntaxError('non-JSON');
  await assert.rejects(fetchServerConfig({fetchImpl:async()=>({ok:true,json:async()=>{throw malformed;}})}),err=>err===malformed);
  const timeout=new DOMException('timed out','TimeoutError');
  await assert.rejects(fetchServerConfig({fetchImpl:async(path,{signal})=>{
    assert.ok(signal instanceof AbortSignal);
    throw timeout;
  }}),err=>err===timeout);
});
