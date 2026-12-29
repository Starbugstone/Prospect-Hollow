import { afterEach, expect, it, vi } from 'vitest';
import {
  findNode,
  mountComponent,
  clientComponent,
  nodeText,
  settle,
} from './helpers/componentMount';
import { restoreSave } from '../src/services/cloudProfile';
import TownManage from '../src/components/account/TownManage.vue';

const saved = vi.hoisted(() => ({ town: { era: 'frontier', buildings: {}, coins: 5 } }));
vi.mock('../src/services/cloudProfile', async () => {
  const { reactive } = await import('vue');
  return {
    cloud: reactive({ account: { id: 'owner' }, towns: [], storageVersion: 0, error: '' }),
    refreshAccount: vi.fn(),
    request: vi.fn(async () => ({ revisions: [{ revision: 3, updatedAt: 90, profile: saved }] })),
    restoreSave: vi.fn(),
    townAction: vi.fn(),
    getRecovery: vi.fn(),
  };
});
vi.mock('../src/components/account/accountContext', async (original) => {
  const { ref } = await import('vue');
  const context = { busy: ref(false), message: ref(''), act: (run) => run() };
  return { ...(await original()), useAccountContext: () => context };
});
vi.mock('../src/composables/useSaveImport', () => ({ useSaveImport: () => ({}) }));
vi.mock('../src/stores/campaignStore', () => ({ useCampaignStore: () => ({}) }));
vi.mock('../src/stores/gameStore', () => ({ useGameStore: () => ({ sessionActive: false }) }));
vi.mock('../src/components/GameIcon.vue', () => ({ default: { render: () => null } }));
vi.mock('../src/components/honours/HonourAccountSection.vue', () => ({
  default: { render: () => null },
}));
vi.mock('../src/components/account/TownDeleteDialog.vue', () => ({
  default: { render: () => null },
}));

let mounted;
afterEach(() => mounted?.unmount());

async function openHistory() {
  const path = 'src/components/account/TownManage.vue';
  const meta = { id: 'town', name: 'Dustwater', sequence: 7, baseRevision: 4, cloudAt: 100 };
  mounted = mountComponent(clientComponent(TownManage, path), { active: { meta, profile: saved } });
  await settle();
  const press = async (label) => {
    const button = findNode(
      mounted.root,
      (entry) => entry.type === 'button' && nodeText(entry).trim() === label,
    );
    button.props.onClick();
    await settle();
  };
  await press('Restore');
  await press('Restore this save');
}
const refusal = () => findNode(mounted.root, (entry) => entry.props?.role === 'alert');
it('restores the chosen save over the town the player saw when confirming', async () => {
  await openHistory();
  expect(refusal()).toBeFalsy();
  expect(restoreSave).toHaveBeenCalledExactlyOnceWith('town', saved, {
    sequence: 7,
    baseRevision: 4,
  });
});
it('says beside the saves why one was not restored', async () => {
  restoreSave.mockRejectedValueOnce(new Error('The cloud save changed first.'));
  await openHistory();
  expect(nodeText(refusal()).trim()).toBe('The cloud save changed first.');
});
