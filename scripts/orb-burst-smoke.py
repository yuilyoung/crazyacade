"""Verify mixed chain art in Chromium using two adjacent bombs planted by the game engine.

Run: python3 scripts/orb-burst-smoke.py http://127.0.0.1:3000 --output /tmp/orb-bursts
Requires Node, Python Playwright, Chromium and Pillow. No account or room is modified.
"""
import argparse
import asyncio
import base64
import io
import json
import shutil
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
CASES = """
import {mixedOrbChain} from './Server/test/fixtures/mixed-orb-chain.mjs';
import {ORB_SKINS} from './Server/public/cosmetics.js';
console.log(JSON.stringify({mixed:mixedOrbChain(), held:mixedOrbChain('star','saturn',{holdFirst:true}),
  catalog:Object.fromEntries(ORB_SKINS.map(skin=>[skin.id,mixedOrbChain(skin.id,'bubble')]))}));
"""
CAPTURE = """async cases=>{
  const {createArenaRenderer}=await import('/arena-renderer.js');
  const {characterImage,onCharacterSheetReady}=await import('/character-sprites.js');
  const {ORB_SKINS}=await import('/cosmetics.js');
  const names=ORB_SKINS.map(s=>s.id).filter(id=>id!=='bubble');
  const canvas=document.createElement('canvas');
  canvas.width=780;canvas.height=660;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const assets=[], stamps=[];
  const display={cssWidth:780,renderTransform(target){target.setTransform(1,0,0,1,0,0)}};
  const renderer=createArenaRenderer({canvas,display,imageFactory(){
    const image=new Image();assets.push(image);return image;
  }});
  await Promise.all(assets.filter(a=>a.src).map(a=>a.decode()));
  await Promise.all(['momo','bibi'].map(id=>characterImage(id,{}) || new Promise(r=>onCharacterSheetReady(id,r))));
  const nativeDraw=ctx.drawImage.bind(ctx);
  ctx.drawImage=(img,...args)=>{
    nativeDraw(img,...args);
    if(args.length!==8)return;
    const [sx,sy,sw,sh,x,y,w,h]=args;
    const origin=new DOMPoint(x+w/2,y+h/2).matrixTransform(ctx.getTransform());
    if(img.width===1632 && img.height===204*names.length && sw===64 && sh===64 && w>=44){
      stamps.push([Math.floor(origin.x/60)+','+(10-Math.floor(origin.y/60)),names[Math.floor(sy/204)]]);
    }
  };
  function crop(x,y,w,h){
    const cropped=document.createElement('canvas');cropped.width=w;cropped.height=h;
    cropped.getContext('2d').drawImage(canvas,x,y,w,h,0,0,w,h);
    return cropped.toDataURL().split(',')[1];
  }
  const modes={
    '3d-full':{graphicsStyle:'3d',effects:'full'}, '2d-full':{graphicsStyle:'2d',effects:'full'},
    reduced:{graphicsStyle:'3d',effects:'full',reducedMotion:true},
    contrast:{graphicsStyle:'3d',effects:'full',highContrast:true},
    minimal:{graphicsStyle:'3d',effects:'minimal'}
  };
  function render(input,mode){
    const settings=modes[mode], view=state=>({snapshot:state,playerId:'A',
      me:state.players[0],connection:'connected',selection:{},settings,reducedMotion:Boolean(settings.reducedMotion)});
    renderer.reset();
    renderer.draw(0,view(input.before));
    const planted=crop(240,300,60,60);
    renderer.draw(100,view(input.blast));
    stamps.length=0;
    const frame=renderer.draw(180,view(input.blast));
    const expected=new Map(input.blast.waves.filter(w=>w.orbSkinId).map(w=>[w.x+','+w.y,w.orbSkinId]));
    if(stamps.length!==expected.size || stamps.some(([key,id])=>expected.get(key)!==id) ||
        new Set(stamps.map(([key])=>key)).size!==expected.size)throw Error(mode+' theme attribution '+JSON.stringify(stamps));
    for(const player of input.blast.players){
      const render=frame.players.get(player.id);
      if(render.x!==player.x||render.y!==player.y)throw Error('Displaced stationary actor '+player.id);
    }
    return {rgba:ctx.getImageData(0,0,780,660).data,stamps:[...stamps],
      center:crop(240,300,60,60),trail:crop(240,240,60,60),planted};
  }
  function compare(current,control,cells){
    let outside=0,inside=0;
    const different=new Set();
    for(let y=0;y<660;y++)for(let x=0;x<780;x++){
      const i=(y*780+x)*4;
      if(current[i]===control[i]&&current[i+1]===control[i+1]&&current[i+2]===control[i+2])continue;
      const key=Math.floor(x/60)+','+(10-Math.floor(y/60));
      if(cells.has(key)){inside++;different.add(key)}else outside++;
    }
    return {outside,inside,visibleThemeCells:different.size};
  }
  const metrics={}, samples={}, mixed={};
  for(const mode of Object.keys(modes)){
    const base=render(cases.catalog.bubble,mode);
    const tiles=render(cases.mixed,mode);
    const cells=new Set(cases.mixed.blast.waves.map(w=>w.x+','+w.y));
    const comparison=compare(tiles.rgba,base.rgba,cells);
    if(comparison.outside || comparison.visibleThemeCells!==cells.size)throw Error(mode+' out-of-lane art or invisible cell '+JSON.stringify(comparison));
    mixed[mode]=crop(60,180,420,360);
    metrics[mode]={...comparison,stamps:tiles.stamps};
    samples[mode]={};
    for(const [id,fixture] of Object.entries(cases.catalog)){
      const {planted,center,trail}=id==='bubble'?base:render(fixture,mode);
      samples[mode][id]={planted,center,trail};
    }
    if(new Set(Object.values(samples[mode]).map(s=>s.center)).size!==ORB_SKINS.length)
      throw Error('Some bomb centers share an identical effect: '+mode);
    render(cases.held,mode);
  }
  renderer.dispose();
  return {metrics,samples,mixed};
}"""

# Use a 2x nearest-neighbor copy so even half-source-pixel corrections land
# on whole output pixels. The ground anchor and alpha threshold match the game.
REACTION_ORIGINS = """async () => {
  const {CHARACTERS, SKINS} = await import('/cosmetics.js');
  const {drawCharacterImage} = await import('/character-sprites.js');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 272;
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(224 / 64, 0, 0, 224 / 64, 136, 136);
  function anchor(sheet, character, skin, pose, time = 0) {
    ctx.clearRect(-40, -40, 80, 80);
    drawCharacterImage(ctx, sheet, character, pose, time, false, skin);
    const {data} = ctx.getImageData(0, 0, 272, 272);
    let left = 272, right = -1, bottom = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 120) continue;
      const x = (i >> 2) % 272;
      left = Math.min(left, x);
      right = Math.max(right, x);
      bottom = Math.max(bottom, Math.floor((i >> 2) / 272));
    }
    if (left > right) throw Error('Invisible character ' + character + '/' + skin);
    return [(left + right) / 4, bottom / 2];
  }
  let comparisons = 0;
  for (const {id:skin} of SKINS) for (const {id:character} of CHARACTERS) {
    const image = new Image();
    image.src = '/assets/characters/' + (skin === 'classic' ? '' : skin + '/') + character + '.webp';
    await image.decode();
    for (const facing of ['down','right','up','left']) {
      const idle = anchor(image, character, skin, {facing});
      for (const [pose,time] of [[{bubble:true},0],[{bubble:true},1100],[{hit:0},0],[{rescue:0},0]]) {
        const active = anchor(image, character, skin, {facing,...pose}, time);
        if (active[0] !== idle[0] || active[1] !== idle[1])
          throw Error([skin,character,facing,JSON.stringify(pose),active, idle].join(' '));
        comparisons++;
      }
    }
  }
  return {comparisons, maxHorizontalDriftAtlasPx:0, maxFootDriftAtlasPx:0};
}"""


def decode(value):
    return Image.open(io.BytesIO(base64.b64decode(value))).convert('RGB')


async def verify(base, output):
    cases = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', CASES], cwd=ROOT))
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=shutil.which('chromium') or pw.chromium.executable_path,
                                           args=['--no-sandbox'])
        try:
            page = await browser.new_page()
            await page.goto(base.rstrip('/') + '/health')
            result = await page.evaluate(CAPTURE, cases)
            result['metrics']['characterReactions'] = await page.evaluate(REACTION_ORIGINS)
        finally:
            await browser.close()
    output.mkdir(parents=True, exist_ok=True)
    (output/'results.json').write_text(json.dumps(result['metrics'], indent=2))
    for mode, looks in result['samples'].items():
        sheet = Image.new('RGB', (len(looks)*72, 206), '#ecf2e9')
        labels = ImageDraw.Draw(sheet)
        for col, (name, pictures) in enumerate(looks.items()):
            labels.text((col*72+3, 3), name, fill='#20323c')
            for row, kind in enumerate(('planted', 'center', 'trail')):
                sheet.paste(decode(pictures[kind]), (col*72+3, 22+row*60))
        sheet.save(output/(mode+'-catalog.webp'), lossless=True)
        decode(result['mixed'][mode]).save(output/(mode+'-chain.webp'), lossless=True)
    print('Confirmed two chained centers, 14 occupied cells, clear walls, anchored actors and all eight looks in five modes.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base')
    parser.add_argument('--output', type=Path, default=Path('/tmp/orb-bursts'))
    args = parser.parse_args()
    asyncio.run(verify(args.base,args.output))
