import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ESLint } from 'eslint';
import { parse } from 'vue/compiler-sfc';
import { MAP_OVERLAY_ELEMENTS, MAP_OVERLAY_FILES } from '../eslint.config.js';

// The player asked that the settlement maps stay uncluttered (AGENTS.md, settlement maps):
// whatever is drawn over a map holds only labels, action buttons and the header, while
// lists, dropdowns and letters belong in the Build, Story or More tabs. ESLint enforces it
// per file; this test finds everything drawn inside TownView's map frame, so a new overlay
// component cannot slip past that list.

const VIEW = 'src/components/town/TownView.vue';
// The tabs' sheets and dialogs, which may hold lists, never count as map overlays.
const TABS = new Set(['TownDialog']);
const BUILT_INS = new Set(['Transition', 'TransitionGroup', 'KeepAlive', 'Suspense', 'Teleport']);
// @vue/compiler-core's NodeTypes.ELEMENT and ElementTypes.COMPONENT.
const ELEMENT = 1,
  COMPONENT = 1;
const pascal = (tag) => tag.replace(/(?:^|-)(\w)/g, (_, letter) => letter.toUpperCase());

function component(file) {
  const { descriptor } = parse(readFileSync(file, 'utf8'));
  const script = `${descriptor.script?.content ?? ''}\n${descriptor.scriptSetup?.content ?? ''}`;
  // Every component file it imports, statically or lazily, by local name.
  const imports = new Map();
  for (const pattern of [
    /import\s+(\w+)\s+from\s+['"](\.[^'"]+\.vue)['"]/g,
    /(\w+)\s*=\s*asyncGame(?:View|Dialog)\(\s*\(\)\s*=>\s*import\(\s*['"](\.[^'"]+\.vue)['"]/g,
  ])
    for (const [, name, path] of script.matchAll(pattern))
      imports.set(name, relative('.', resolve(dirname(file), path)));
  return { template: descriptor.template?.ast ?? { children: [] }, imports };
}
// The elements of a template subtree, skipping the tabs' dialogs and their contents.
function* elements(node) {
  for (const child of node.children ?? []) {
    if (child.type !== ELEMENT || TABS.has(pascal(child.tag))) continue;
    yield child;
    yield* elements(child);
  }
}
const isFrame = (node) =>
  node.props?.some(
    (prop) => prop.name === 'class' && prop.value?.content.split(/\s+/).includes('town-map-frame'),
  );
function find(node, match) {
  for (const element of elements(node)) if (match(element)) return element;
  return null;
}

// Every element and component drawn over the maps: the map frame in TownView, then each
// component in it and, recursively, every component those import.
function overlays() {
  const view = component(VIEW);
  const frame = find(view.template, isFrame);
  expect(frame, 'TownView has a .town-map-frame').not.toBeNull();
  const drawn = [{ file: `${VIEW} .town-map-frame`, nodes: [...elements(frame)] }];
  const files = new Set();
  const unresolved = [];
  const visit = (file, owner, tag) => {
    const name = pascal(tag);
    if (BUILT_INS.has(name)) return;
    const path = owner.imports.get(name);
    if (!path) return unresolved.push(`${file}: <${tag}>`);
    if (files.has(path)) return;
    files.add(path);
    const child = component(path);
    drawn.push({ file: path, nodes: [...elements(child.template)] });
    // Imports, not just template tags, so `<component :is>` choices are covered too.
    for (const imported of child.imports.keys()) visit(path, child, imported);
    for (const node of elements(child.template))
      if (node.tagType === COMPONENT && node.tag !== 'component') visit(path, child, node.tag);
  };
  for (const node of elements(frame)) if (node.tagType === COMPONENT) visit(VIEW, view, node.tag);
  return { frame, drawn, files: [...files].sort(), unresolved };
}

describe('Map overlays hold only labels, action buttons and the header', () => {
  const { frame, drawn, files, unresolved } = overlays();
  const eslint = new ESLint();
  // What the overlay rules say about a piece of template drawn over a map.
  async function complaints(source, filePath = 'src/components/town/TownMoonView.vue') {
    const [{ messages }] = await eslint.lintText(source, { filePath });
    return messages.filter(
      ({ ruleId, fatal }) => fatal || /^vue\/no-restricted-(html-elements|syntax)$/.test(ruleId),
    );
  }

  it('finds every component drawn over the maps', () => {
    // A dynamic or global component in the frame cannot be checked: name it in an import.
    expect(unresolved).toEqual([]);
    expect(files).toEqual(expect.arrayContaining(['src/components/town/TownScene.vue']));
    expect(files).toEqual(expect.arrayContaining(['src/components/town/TownMoonView.vue']));
  });

  it('draws no list, dropdown or letter inside the map frame', () => {
    const banned = drawn.flatMap(({ file, nodes }) =>
      nodes
        .filter((node) => MAP_OVERLAY_ELEMENTS.includes(node.tag))
        .map((node) => `${file}:${node.loc.start.line} <${node.tag}>`),
    );
    expect(banned).toEqual([]);
  });

  it('puts every overlay component under the ESLint overlay rule', async () => {
    expect(MAP_OVERLAY_FILES.filter((file) => !existsSync(file))).toEqual([]);
    expect(files.filter((file) => !MAP_OVERLAY_FILES.includes(file))).toEqual([]);
    for (const file of files) {
      const config = await eslint.calculateConfigForFile(file);
      const [severity, ...options] = config.rules['vue/no-restricted-html-elements'] ?? [0];
      expect([severity, file]).toEqual([2, file]);
      expect(options.map((option) => option.element)).toEqual(
        expect.arrayContaining(MAP_OVERLAY_ELEMENTS),
      );
      expect(config.rules['vue/no-restricted-syntax']?.[0], file).toBe(2);
    }
  });

  // TownView holds the tabs too, so ESLint checks its map frame here.
  it('hides no list, dropdown or letter behind a component in the map frame', async () => {
    expect(await complaints(`<template>${frame.loc.source}</template>\n`)).toEqual([]);
  });

  it.each([
    ['<GameViewStatus cover />', 1],
    ['<game-view-status cover />', 1],
    ['<GameViewStatus :cover="!graphicsReady" />', 1],
    ['<GameViewStatus v-bind="{ cover: true }" />', 1],
    ['<GameViewStatus :[name]="true" />', 1],
    ['<GameViewStatus v-model:cover="active" />', 1],
    ['<GameViewStatus v-html="text" />', 1],
    ["<component :is=\"open ? 'dialog' : 'section'\" />", 1],
    ["<component :is=\"open ? 'div' : 'ul'\" />", 1],
    ['<Component :is="\'dialog\'" />', 1],
    ['<component :is="`dialog`" />', 1],
    ['<component :is="\'DIALOG\'" open />', 1],
    ["<component :is=\"open ? 'Select' : 'div'\" />", 1],
    ['<component :is="panel" />', 1],
    ['<component v-bind="{ is: \'dialog\' }" />', 1],
    ['<component is="ul" />', 1],
    ['<component is="UL" />', 1],
    ['<TransitionGroup tag="ul" />', 1],
    ['<transition-group tag="UL" />', 1],
    ['<TransitionGroup :tag="\'ul\'" />', 1],
    ["<TransitionGroup :tag=\"open ? 'dialog' : 'div'\" />", 1],
    ['<TownIcon is="vue:dialog" open />', 1],
    ['<div is="vue:select" />', 1],
    ['<component is="vue:dialog" />', 1],
    ['<dialog />', 1],
    ['<DIALOG />', 1],
    ['<GameViewStatus v-if="!graphicsReady" label="Preparing your village…" />', 0],
    ['<GameViewStatus :cover="false" />', 0],
    ['<GameViewStatus v-show="busy" :key="town" :failed="broken" :label="text" />', 0],
    ['<TownCrest cover />', 0],
    ["<component :is=\"mode === 'summary' ? 'section' : 'div'\" />", 0],
    ['<component :is="image ? \'img\' : TownIcon" />', 0],
    ['<component :is="\'DIV\'" />', 0],
    ['<TransitionGroup tag="div" name="fade" />', 0],
    ["<TransitionGroup :tag=\"wide ? 'section' : 'div'\" />", 0],
  ])('checks %s', async (overlay, found) => {
    // The same frame with this in it.
    const end = frame.loc.source.lastIndexOf('</');
    const source = `${frame.loc.source.slice(0, end)}${overlay}${frame.loc.source.slice(end)}`;
    expect(await complaints(`<template>${source}</template>\n`)).toHaveLength(found);
  });

  it('names what is allowed instead', async () => {
    const [{ message: notice }] = await complaints(
      '<template><GameViewStatus cover /></template>\n',
    );
    expect(notice).toMatch(/only takes class, failed, .* and v-if, v-else-if, v-else, v-show\./);
    const [{ message: choice }] = await complaints('<template><component is="ul" /></template>\n');
    expect(choice).toMatch(/may only become button, div, .*, TownIcon/);
  });

  // Only its own root may turn into a dialog.
  const ROOT = "<component :is=\"cover ? 'dialog' : 'section'\" />";
  it.each([
    ['', 0],
    ['<component :is="\'ul\'" />', 1],
    ["<component :is=\"failed ? 'dialog' : 'section'\" />", 1],
    [ROOT, 1],
    [`<div>${ROOT}</div>`, 1],
    ['<ul></ul>', 1],
  ])('checks the notice with %s in it', async (inside, found) => {
    const file = 'src/components/GameViewStatus.vue';
    const notice = readFileSync(file, 'utf8').replace('<h2>', `${inside}<h2>`);
    expect(await complaints(notice, file)).toHaveLength(found);
  });
  it('checks the notice with a second root', async () => {
    const file = 'src/components/GameViewStatus.vue';
    const end = readFileSync(file, 'utf8').split('</template>');
    expect(await complaints(end.join(`${ROOT}</template>`), file)).toHaveLength(1);
  });
});
