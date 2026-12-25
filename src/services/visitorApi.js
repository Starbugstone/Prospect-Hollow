import { accountRequest, cloud, request } from './cloudProfile';

// Who is visiting: the account of the open game, or on a share link whoever is signed in.
export const loadVisitorProfile = () =>
  request('account/profile', undefined, 'GET', true, cloud.account?.id);
// The public profile of the account whose Mayor's Office is open.
export const loadPublicProfile = (account) => accountRequest(account, 'account/profile');
export const savePublicProfile = (account, profile) =>
  accountRequest(account, 'account/profile', profile, 'PATCH');
// `account` is the open account the visitor's profile was loaded for; a share link has none.
export const joinVillage = (id, presence, account) =>
  request(`villages/${encodeURIComponent(id)}/presence`, presence, 'POST', true, account);
// Departure is authorized solely by the random lease token. It remains usable
// after sign-out, and keepalive lets navigation finish without abandoning it.
export const leaveVillage = (id, presence) =>
  fetch(
    `${(import.meta.env.VITE_API_BASE ?? '/api/v1').replace(/\/$/, '')}/villages/${encodeURIComponent(id)}/presence`,
    {
      method: 'DELETE',
      credentials: 'same-origin',
      keepalive: true,
      signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(presence),
    },
  );
export const townVisitors = (id, page = 1) =>
  request(`towns/${encodeURIComponent(id)}/visitors?page=${page}`);
export const villageVisitors = (id, page = 1) =>
  request(`villages/${encodeURIComponent(id)}/visitors?page=${page}`, undefined, 'GET', true);
