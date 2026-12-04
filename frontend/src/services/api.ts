import {
  Profile,
  ProfileAnalyzeResponse,
  DiscoveryRunRequest,
  DiscoveryRunResponse,
  SavedProfileItem,
  AnalyticsOverview
} from '../types';
import { mockBackend } from './mockBackend';

const BASE_URL = '';

const isStaticDemoHost = () =>
  typeof window !== 'undefined' && window.location.hostname.endsWith('github.io');

async function withFallback<T>(apiCall: () => Promise<T>, fallbackCall: () => Promise<T>): Promise<T> {
  if (isStaticDemoHost()) {
    return fallbackCall();
  }
  try {
    return await apiCall();
  } catch {
    return fallbackCall();
  }
}

export async function fetchHealth() {
  return withFallback(
    async () => {
      const res = await fetch(`${BASE_URL}/health`);
      if (!res.ok) throw new Error('Health check failed');
      return res.json();
    },
    () => mockBackend.fetchHealth()
  );
}

export async function fetchProfiles(params?: { search?: string; category?: string; location?: string; limit?: number }) {
  return withFallback(
    async () => {
      const query = new URLSearchParams();
      if (params?.search) query.append('search', params.search);
      if (params?.category) query.append('category', params.category);
      if (params?.location) query.append('location', params.location);
      if (params?.limit) query.append('limit', params.limit.toString());

      const res = await fetch(`${BASE_URL}/api/profiles?${query.toString()}`);
      if (!res.ok) throw new Error('Failed to fetch profiles');
      return (await res.json()) as Profile[];
    },
    () => mockBackend.fetchProfiles(params)
  );
}

export async function fetchProfileById(id: string) {
  return withFallback(
    async () => {
      const res = await fetch(`${BASE_URL}/api/profiles/${id}`);
      if (!res.ok) throw new Error(`Profile ${id} not found`);
      return (await res.json()) as Profile;
    },
    () => mockBackend.fetchProfileById(id)
  );
}

export async function analyzeProfileText(rawText: string, profileUrl?: string) {
  return withFallback(
    async () => {
      const res = await fetch(`${BASE_URL}/api/profiles/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw_text: rawText, profile_url: profileUrl })
      });
      if (!res.ok) throw new Error('Analysis failed');
      return (await res.json()) as ProfileAnalyzeResponse;
    },
    () => mockBackend.analyzeProfileText(rawText, profileUrl)
  );
}

export async function runDiscovery(request: DiscoveryRunRequest) {
  return withFallback(
    async () => {
      const res = await fetch(`${BASE_URL}/api/discovery/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request)
      });
      if (!res.ok) throw new Error('Discovery failed');
      return (await res.json()) as DiscoveryRunResponse;
    },
    () => mockBackend.runDiscovery(request)
  );
}

export async function fetchDiscoveryRun(runId: string) {
  return withFallback(
    async () => {
      const res = await fetch(`${BASE_URL}/api/discovery/${runId}`);
      if (!res.ok) throw new Error('Failed to fetch run');
      return (await res.json()) as DiscoveryRunResponse;
    },
    () => mockBackend.fetchDiscoveryRun(runId)
  );
}

export async function fetchRecentDiscoveryRuns() {
  return withFallback(
    async () => {
      const res = await fetch(`${BASE_URL}/api/discovery/runs/recent`);
      if (!res.ok) throw new Error('Failed to fetch recent discovery runs');
      return (await res.json()) as Array<{
        run_id: string;
        reference_name: string;
        reference_query: string;
        status: string;
        created_at: string;
        candidates_count: number;
      }>;
    },
    () => mockBackend.fetchRecentDiscoveryRuns()
  );
}

export async function saveProfileToShortlist(profileId: string, notes: string = '') {
  return withFallback(
    async () => {
      const res = await fetch(`${BASE_URL}/api/profiles/${profileId}/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile_id: profileId, notes })
      });
      if (!res.ok) throw new Error('Failed to save profile');
      return res.json();
    },
    () => mockBackend.saveProfileToShortlist(profileId, notes)
  );
}

export async function fetchSavedProfiles() {
  return withFallback(
    async () => {
      const res = await fetch(`${BASE_URL}/api/saved`);
      if (!res.ok) throw new Error('Failed to fetch saved profiles');
      return (await res.json()) as SavedProfileItem[];
    },
    () => mockBackend.fetchSavedProfiles()
  );
}

export async function removeSavedProfile(profileId: string) {
  return withFallback(
    async () => {
      const res = await fetch(`${BASE_URL}/api/saved/${profileId}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error('Failed to remove saved profile');
      return res.json();
    },
    () => mockBackend.removeSavedProfile(profileId)
  );
}

export async function fetchAnalytics() {
  return withFallback(
    async () => {
      const res = await fetch(`${BASE_URL}/api/analytics/overview`);
      if (!res.ok) throw new Error('Failed to fetch analytics');
      return (await res.json()) as AnalyticsOverview;
    },
    () => mockBackend.fetchAnalytics()
  );
}

export async function uploadProfilesCSV(file: File) {
  return withFallback(
    async () => {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(`${BASE_URL}/api/profiles/import`, {
        method: 'POST',
        body: formData
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.detail || 'CSV Import failed');
      }
      return res.json();
    },
    () => mockBackend.uploadProfilesCSV(file)
  );
}
