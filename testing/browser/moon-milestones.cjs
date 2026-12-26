// The Moon's three story milestones (MoonMilestones.js): The Wayfarer sails, comes home with
// its garden, and the First Grove wakes the Vale. Plays each through the shared presentation
// timeline, checks that the camera never sinks into the ground, that skipping halfway gives
// the lots, the ship and the camera back, and photographs the districts before and after.
// Run against Docker Vite with moon-input.cjs's Playwright setup. PH_SCENES, PH_TIMES and
// PH_SIZES narrow a run; screenshots go to PH_SCREENSHOT_DIR when set.
const assert = require('node:assert/strict');
const { chromium, SOFTWARE_WEBGL, moonPage, openFixture, pageErrors } = require('./helpers.cjs');
const shotDir = process.env.PH_SCREENSHOT_DIR;
const list = (value, fallback) => (value ? value.split(',') : fallback);
const SIZES = list(process.env.PH_SIZES, ['1280x720', '390x844']).map((size) =>
  size.split('x').map(Number),
);
const fixture = moonPage(`
import {createApp,h,reactive} from '/node_modules/.vite/deps/vue.js';
import Moon from '/src/components/town/TownMoonView.vue';
import {MOON_LOTS,moonLotDistrict} from '/src/data/moonSettlement.js';
import {TOWN_PRESENTATIONS} from '/src/data/townPresentations.js';
import {createTown} from '/src/data/town.js';
const view=reactive({town:null,presentation:null});window.view=view;
// Everything built but what a scene is about: its milestone building stands at that level,
// and the districts' later buildings wait.
window.stage=(id,done)=>{
  const town=createTown();town.era=id==='wayfarer-departure'?'starward-passage':'returning-spring';
  Object.assign(town.buildings,{spaceElevator:3,signalTerrace:3});
  for(const lot of Object.keys(MOON_LOTS)){
    const district=moonLotDistrict(lot)?.id;
    town.buildings[lot]=district==='glasswaterVale'?(id==='first-spring'?3:0):3;
  }
  const {building,level}=TOWN_PRESENTATIONS[id];
  town.buildings[building]=done?level:level-1;
  if(id==='wayfarer-homecoming'&&done)town.buildings.receivingDock=1;
  view.town=town;
};
window.stage('wayfarer-departure',false);
window.show=(id)=>{view.presentation=id?TOWN_PRESENTATIONS[id]:null};
window.app=createApp({render:()=>h(Moon,{ref:'moon',active:false,town:view.town,presentation:view.presentation,indicators:{},reducedMotion:false})});app.mount('#fixture');
window.getMoon=()=>app._instance.subTree.component.setupState;
window.frameAt=(t,still=false)=>{const s=getMoon().scene;s.elapsed=t;s.move(t);s.presentationFrame(t,still)};
window.look=(eye,target)=>{const s=getMoon().scene;s.controls.target.set(...target);s.camera.position.set(...eye);s.controls.update();s.aimSun();s.elapsed+=20;s.move(s.elapsed);s.move(s.elapsed);s.viewChanged=true;s.render()};
`);
const SCENES = {
  'wayfarer-departure': {
    duration: 18,
    views: [
      [
        [84, 17, 38],
        [106, 0, 0],
      ],
    ],
  },
  'wayfarer-homecoming': { duration: 22, views: [] },
  'first-spring': {
    duration: 20,
    views: [
      [
        [-52, 20, -34],
        [-75, 0, -75],
      ],
      [
        [-62, 3.5, -52],
        [-78, 2, -80],
      ],
    ],
  },
};
(async () => {
  const browser = await chromium.launch({ args: SOFTWARE_WEBGL });
  try {
    for (const [width, height] of SIZES) {
      const page = await browser.newPage({ viewport: { width, height } });
      page.setDefaultTimeout(180000);
      const errors = pageErrors(page, { echo: true });
      await openFixture(page, 'moon-milestones-test', fixture);
      await page.waitForFunction(() => !!window.getMoon?.().scene);
      await page.evaluate(() => {
        const s = window.getMoon().scene;
        s.setMotion(false);
        s.renderer.setAnimationLoop(null);
      });
      const shoot = async (name) =>
        shotDir &&
        (await page.screenshot({ path: `${shotDir}/${name}-${width}x${height}.png`, type: 'png' }));
      for (const id of list(process.env.PH_SCENES, Object.keys(SCENES))) {
        const { duration, views } = SCENES[id];
        const pose = async (when) => {
          for (const [n, [eye, target]] of views.entries()) {
            await page.evaluate(([e, t]) => window.look(e, t), [eye, target]);
            await shoot(`${id}-${when}-${n}`);
          }
        };
        await page.evaluate((scene) => window.stage(scene, false), id);
        await page.waitForTimeout(50);
        await pose('before');
        await page.evaluate((scene) => window.stage(scene, true), id);
        await page.waitForTimeout(50);
        const start = await page.evaluate(() => {
          const s = window.getMoon().scene;
          return [...s.camera.position.toArray(), ...s.controls.target.toArray()];
        });
        await page.evaluate((scene) => window.show(scene), id);
        await page.waitForFunction(() => !!window.getMoon().scene.presentation);
        const times = list(process.env.PH_TIMES, null)?.map(Number) ?? [
          ...Array.from({ length: Math.floor(duration / 2) + 1 }, (_, n) => n * 2),
        ];
        const peak = [0, 0];
        for (const time of times) {
          const [clear, ...cost] = await page.evaluate((t) => {
            window.frameAt(t);
            const s = window.getMoon().scene,
              { x, y, z } = s.camera.position,
              { calls, triangles } = s.renderer.info.render;
            return [y - s.terrainHeight(x, z), calls, triangles];
          }, time);
          cost.forEach((value, n) => (peak[n] = Math.max(peak[n], value)));
          assert.ok(clear > 0.5, `${id} at ${time}s: the camera is ${clear} above the ground`);
          await shoot(`${id}-${String(time).padStart(4, '0')}`);
        }
        // Skipped halfway: everything the scene borrowed is back, and the camera flies home.
        const after = await page.evaluate(async () => {
          const s = window.getMoon().scene;
          window.frameAt(8);
          window.show(null);
          await new Promise((done) => setTimeout(done, 50));
          const restored = {
            held: s.heldLots.size,
            staged: s.wayfarer.staged,
            left: s.scene.children.filter(({ name }) => /^Milestone/.test(name)).length,
          };
          for (let n = 0; n < 30; n++) {
            s.elapsed += 0.05;
            (await import('/src/game/town/TownEventCamera.js')).updateEventCamera(s);
          }
          restored.camera = [...s.camera.position.toArray(), ...s.controls.target.toArray()];
          return restored;
        });
        assert.deepEqual([after.held, after.staged, after.left], [0, false, 0]);
        after.camera.forEach((value, n) =>
          assert.ok(Math.abs(value - start[n]) < 0.01, `${id}: the player's view returns`),
        );
        await pose('after');
        assert.ok(peak[0] < 400 && peak[1] < 400000, `${id}: ${peak} draws and triangles`);
        console.log(`${id} ${width}x${height}: ok (up to ${peak[0]} draws, ${peak[1]} triangles)`);
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
