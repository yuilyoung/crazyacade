"""Real Web Audio controls and offline audition. Writes original music preview WAV."""
import asyncio
import base64
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import urllib.request
from playwright.async_api import async_playwright

ROOT=Path(__file__).resolve().parents[1]

AUDIO_METERS = '''
window.__contexts=[]; window.__audioStarts=0; window.__meters=[];
const Native=window.AudioContext;
window.AudioContext=class extends Native {
  constructor(...args){ super(...args); window.__contexts.push(this); }
  createOscillator(){const node=super.createOscillator(), start=node.start;
    node.start=function(...args){window.__audioStarts++;return start.apply(this,args)};return node;}
};
// Tap the two production master gains, after gain and comfort filtering.
const connect=AudioNode.prototype.connect;
AudioNode.prototype.connect=function(target,...args){
  if(this.context instanceof Native && target===this.context.destination){
    const meter=this.context.createAnalyser();meter.fftSize=512;
    connect.call(this,meter);window.__meters.push(meter);
  }
  return connect.call(this,target,...args);
};
window.__peak=[0,0];
window.setInterval(()=>{
  const samples=new Float32Array(512);
  window.__meters.forEach((meter,index)=>{
    meter.getFloatTimeDomainData(samples);
    let sum=0;for(const value of samples)sum+=value*value;
    window.__peak[index]=Math.max(window.__peak[index],Math.sqrt(sum/samples.length));
  });
},12);
'''

async def check_audio(browser, base):
    page=await browser.new_page(viewport={'width':1440,'height':1000})
    try:
        errors=[]; page.on('pageerror',lambda e:errors.append(str(e)))
        await page.add_init_script(AUDIO_METERS)
        states=[]
        page.on('websocket',lambda ws:ws.on('framereceived',lambda frame:states.append(json.loads(frame))))
        await page.goto(base)
        start=page.locator('#screen-title .shell-title-actions [data-screen="lobby"]')
        await start.wait_for()
        assert await page.evaluate('__contexts.length')==0,'passive title must stay silent'
        assert await page.locator('#title-audio').is_checked()
        await start.focus()
        await page.keyboard.press('Enter')
        await page.wait_for_function('__peak[1] > .003 && __peak[0] > .003')
        assert await page.evaluate('__contexts.length')==1
        live={'lobbyAndEntryRms':await page.evaluate('__peak.slice()')}
        await page.locator('#settings-open').click()
        for name in ['music','sound']:
            assert await page.locator(f'#{name}-toggle').get_attribute('aria-pressed')=='true'
        await page.locator('#volume-toggle').click()
        await page.locator('#music-volume').fill('40')
        await page.locator('#effects-volume').fill('58')
        await page.locator('#sound-toggle').click()
        assert await page.locator('#music-toggle').get_attribute('aria-pressed')=='true'
        await page.locator('#sound-toggle').click()
        await page.locator('#settings-close').click()
        await page.locator('#quick-practice').click()
        await page.locator('#arena[data-phase="playing"]').wait_for()
        await page.locator('#arena').focus()
        await asyncio.sleep(.4)
        await page.evaluate('__peak=[0,0]')
        await page.keyboard.press('Space')
        await page.wait_for_function('__peak[0] > .004 && __peak[1] > .003',timeout=2000)
        live['placementAndBattleRms']=await page.evaluate('__peak.slice()')
        assert any(p.get('bombsPlaced',0)>0 for state in states for p in state.get('players',[]) if not p.get('isBot')), 'server must accept placed orb'
        await asyncio.sleep(.5)
        await page.evaluate('__peak=[0,0]')
        for _ in range(35):
            if any(state.get('waves') for state in states):break
            await asyncio.sleep(.1)
        assert any(state.get('waves') for state in states), 'server must emit a burst'
        await page.wait_for_function('__peak[0] > .012',timeout=1500)
        live['burstRms']=await page.evaluate('__peak[0]')
        await page.locator('#settings-open').click()
        await page.locator('#sound-toggle').click()
        await page.locator('#music-toggle').click()
        await asyncio.sleep(.16)
        await page.evaluate('__peak=[0,0]')
        await asyncio.sleep(.35)
        live['mutedRms']=await page.evaluate('__peak.slice()')
        assert live['mutedRms']==[0,0],live
        await page.locator('#music-toggle').click()
        await page.wait_for_function('__peak[1] > .003')
        await page.evaluate('window.__contexts[0].suspend()')
        paused=await page.evaluate('__audioStarts')
        await asyncio.sleep(.3)
        assert await page.evaluate('__audioStarts')==paused
        await page.locator('#settings-close').click()
        await page.locator('#arena').focus()
        await page.keyboard.press('ArrowRight')
        await page.wait_for_function('__contexts[0].state==="running" && __audioStarts > '+str(paused),timeout=4000)
        await page.evaluate("Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))")
        hidden=await page.evaluate('__audioStarts')
        await asyncio.sleep(2.25)
        assert await page.evaluate('__audioStarts')==hidden,'hidden tab must stop music scheduling'
        await page.evaluate("Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'))")
        await page.wait_for_function('__audioStarts > '+str(hidden),timeout=4000)
        await page.locator('#leave-button').click()
        await page.reload()
        assert await page.evaluate('__contexts.length')==0
        await page.locator('#settings-open').click()
        assert await page.locator('#music-toggle').get_attribute('aria-pressed')=='true'
        assert await page.locator('#sound-toggle').get_attribute('aria-pressed')=='false'
        assert await page.locator('#music-volume').input_value()=='40'
        assert await page.locator('#effects-volume').input_value()=='58'
        await page.locator('#settings-close').click()
        await page.locator('#title-audio').uncheck()
        await start.click()
        assert await page.evaluate('__contexts.length')==0,'silent play must skip the audio device'
        await page.reload()
        await start.wait_for()
        assert not await page.locator('#title-audio').is_checked(),'silent choice must survive reload'
        await start.click()
        assert await page.evaluate('__contexts.length')==0,'saved silent choice must survive game entry'
        mobile = await browser.new_page(viewport={'width':390, 'height':844}, is_mobile=True, has_touch=True)
        try:
            await mobile.add_init_script(AUDIO_METERS)
            await mobile.goto(base)
            assert await mobile.evaluate('__contexts.length')==0
            await mobile.locator('#screen-title [data-play="training"]').tap()
            await mobile.locator('#arena[data-phase="playing"]').wait_for()
            await mobile.wait_for_function('__peak[0] > .003 && __peak[1] > .003')
            live['touchTrainingRms']=await mobile.evaluate('__peak.slice()')
        finally:
            await mobile.close()
        print('PASS: live master gain measurements '+json.dumps(live),flush=True)
        audition=await page.evaluate('''async()=>{
          const {scheduleMusicBar,scheduleEffect,musicBarDuration}=await import('/audio.js');
          const bars=8, rate=44100, barSeconds=musicBarDuration('battle');
          const seconds=bars*barSeconds+1.5;
          const ctx=new OfflineAudioContext(2,Math.ceil(seconds*rate),rate);
          const music=ctx.createGain();music.gain.value=.35;music.connect(ctx.destination);
          const effects=ctx.createGain();effects.gain.value=.6;effects.connect(ctx.destination);
          for(let bar=0;bar<bars;bar++)scheduleMusicBar(ctx,music,.05+bar*barSeconds,bar,'battle');
          ['bomb','wave','dart','chain','rescue','victory'].forEach((kind,i)=>scheduleEffect(ctx,effects,kind,1.5+i*2.2));
          const rendered=await ctx.startRendering();
          let peak=0,power=0; const left=rendered.getChannelData(0),right=rendered.getChannelData(1);
          for(let i=0;i<left.length;i++){if(!Number.isFinite(left[i])||!Number.isFinite(right[i]))throw Error('nonfinite audio');peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));power+=left[i]*left[i];}
          const buffer=new ArrayBuffer(44+left.length*4),view=new DataView(buffer);
          const text=(offset,value)=>[...value].forEach((c,i)=>view.setUint8(offset+i,c.charCodeAt(0)));
          text(0,'RIFF');view.setUint32(4,buffer.byteLength-8,true);text(8,'WAVE');text(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,2,true);view.setUint32(24,rate,true);view.setUint32(28,rate*4,true);view.setUint16(32,4,true);view.setUint16(34,16,true);text(36,'data');view.setUint32(40,left.length*4,true);
          for(let i=0;i<left.length;i++){view.setInt16(44+i*4,Math.max(-1,Math.min(1,left[i]))*32767,true);view.setInt16(46+i*4,Math.max(-1,Math.min(1,right[i]))*32767,true);}
          const bytes=new Uint8Array(buffer);let raw='';for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
          return{seconds,barSeconds,peak,rms:Math.sqrt(power/left.length),wav:btoa(raw)};
        }''')
        assert .005<audition['peak']<.98,audition['peak']
        assert audition['rms']>.001,audition['rms']
        Path('/tmp/poppop-audio-preview.wav').write_bytes(base64.b64decode(audition.pop('wav')))
        profiles=await page.evaluate('''async()=>{
          const {createAudioDirector}=await import('/audio.js');
          const rate=44100, seconds=2, onsetMs=10, highBandHz=4000;
          // One real offline context compares both production signal
          // paths simultaneously: bright/soft dry, then their >4kHz bands.
          const ctx=new OfflineAudioContext(4,rate*seconds,rate);
          const merger=ctx.createChannelMerger(4);merger.connect(ctx.destination);
          const destinations=[0,1].map(index=>{
            const output=ctx.createGain();output.channelCount=1;output.channelCountMode='explicit';
            output.connect(merger,0,index);
            const high=ctx.createBiquadFilter();high.type='highpass';
            high.frequency.value=highBandHz;high.Q.value=.707;
            output.connect(high);high.connect(merger,0,index+2);return output;
          });
          // The adapter supplies actual offline Web Audio nodes to
          // createAudioDirector, including its profile gains/filters.
          // It never constructs or resumes a live audio device.
          class OfflineDevice {
            constructor(){this.destination=destinations.shift();this.sampleRate=rate;}
            get state(){return 'running'} get currentTime(){return ctx.currentTime}
            createGain(){return ctx.createGain()} createOscillator(){return ctx.createOscillator()}
            createBufferSource(){return ctx.createBufferSource()} createBiquadFilter(){return ctx.createBiquadFilter()}
            createBuffer(...args){return ctx.createBuffer(...args)} async close(){} async resume(){}
          }
          const Native=window.AudioContext,directors=[];
          const rms=samples=>{
            let power=0;
            for(const sample of samples){if(!Number.isFinite(sample))throw Error('nonfinite profile audio');power+=sample*sample;}
            return Math.sqrt(power/samples.length);
          };
          try{
            window.AudioContext=OfflineDevice;
            for(const profile of ['bright','soft']){
              const director=createAudioDirector();directors.push(director);
              director.setProfile(profile);await director.setEffectsEnabled(true);
              director.playEffect('wave');director.playEffect('rescue');
            }
            const rendered=await ctx.startRendering();
            const measures=index=>{
              const dry=rendered.getChannelData(index),high=rendered.getChannelData(index+2);
              return{rms:rms(dry),onsetRms:rms(dry.subarray(0,rate*onsetMs/1000)),highBandRms:rms(high)};
            };
            const bright=measures(0),soft=measures(1);
            return{sampleRate:rate,seconds,onsetMs,highBandHz,events:['wave','rescue'],bright,soft,
              ratios:{rms:soft.rms/bright.rms,onset:soft.onsetRms/bright.onsetRms,highBand:soft.highBandRms/bright.highBandRms,
                normalizedOnset:(soft.onsetRms/soft.rms)/(bright.onsetRms/bright.rms),
                normalizedHighBand:(soft.highBandRms/soft.rms)/(bright.highBandRms/bright.rms)}};
          }finally{
            for(const director of directors)director.dispose();window.AudioContext=Native;
          }
        }''')
        profile_path=Path('/tmp/poppop-audio-profile.json')
        profile_path.write_text(json.dumps(profiles,indent=2)+'\n')
        for profile in ['bright','soft']:
            assert profiles[profile]['rms']>.0001,profiles
            assert profiles[profile]['onsetRms']>.0001,profiles
            assert profiles[profile]['highBandRms']>.000001,profiles
        # Normalize by total RMS so reducing volume alone cannot pass
        # as softened attacks/filtering. Broad bounds tolerate DSP
        # differences rather than requiring sample-exact ratios.
        assert 0<profiles['ratios']['rms']<1,profiles
        assert 0<profiles['ratios']['normalizedOnset']<.8,profiles
        assert 0<profiles['ratios']['normalizedHighBand']<.8,profiles
        assert await page.evaluate('__contexts.length')==0,'offline comparison must not create a live audio context'
        assert not errors,errors
        print('PASS: real Web Audio lazy unlock, independent music/effects/volumes, mute, audio interruption recovery, hidden-tab pause, reload autoplay prevention; '+json.dumps(audition),flush=True)
        print('PASS: bright/soft production profiles have nonzero offline output with reduced onset/high-frequency RMS; '+json.dumps(profiles)+'; artifact='+str(profile_path),flush=True)
        return live
    finally:
        await page.close()

async def main():
    with socket.socket() as listener:
        listener.bind(('127.0.0.1',0)); port=listener.getsockname()[1]
    env=dict(os.environ,PORT=str(port),HOST='127.0.0.1',ALLOW_DEV_GUESTS='false',SUPABASE_URL='',SUPABASE_ANON_KEY='',SUPABASE_SERVICE_ROLE_KEY='')
    with tempfile.TemporaryDirectory(prefix='poppop-audio-results-') as storage, tempfile.TemporaryFile() as log:
        env['RESULT_OUTBOX_DIR']=storage
        server=subprocess.Popen(['node','src/index.js'],cwd=ROOT/'Server',env=env,stdout=log,stderr=log)
        try:
            base=f'http://127.0.0.1:{port}'
            for _ in range(80):
                try:
                    with urllib.request.urlopen(base+'/health',timeout=1) as r:
                        if r.status==200: break
                except OSError: await asyncio.sleep(.05)
            else: raise AssertionError('Server did not start')
            async with async_playwright() as pw:
                browser=await pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
                try:
                    await check_audio(browser, base)
                finally: await browser.close()
        finally:
            server.terminate()
            try:server.wait(timeout=5)
            except subprocess.TimeoutExpired:server.kill();server.wait()

if __name__=='__main__':asyncio.run(main())
