import { DEMO_PROFILES } from '../data/demoProfiles';
import {
  AnalyticsOverview,
  CandidateResult,
  DiscoveryRunRequest,
  DiscoveryRunResponse,
  Profile,
  ProfileAnalyzeResponse,
  SavedProfileItem,
} from '../types';

const STORAGE_KEYS = {
  profiles: 'educonnect_demo_profiles_v1',
  saved: 'educonnect_demo_saved_v1',
  runs: 'educonnect_demo_runs_v1',
};

const EDUCATION_KEYWORDS = [
  'cbse', 'icse', 'cisce', 'ib', 'cambridge', 'igcse', 'nep', 'stem', 'steam',
  'k-12', 'curriculum', 'pedagogy', 'accreditation', 'principal', 'trust',
  'edtech', 'faculty', 'assessment', 'turnaround', 'governance', 'school',
];

function getStoredProfiles(): Profile[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.profiles);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return [...DEMO_PROFILES];
}

function getStoredSaved(): SavedProfileItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.saved);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  const initial: SavedProfileItem[] = DEMO_PROFILES.slice(0, 3).map((p, idx) => ({
    id: `saved_${p.id}`,
    profile: p,
    notes: idx === 0 ? 'High-priority CBSE Curriculum Reform advisor' : idx === 1 ? 'Strong IB turnaround track record' : 'EdTech B2B integration partner',
    saved_at: '2026-11-11T09:30:00Z',
  }));
  try {
    localStorage.setItem(STORAGE_KEYS.saved, JSON.stringify(initial));
  } catch {
    // ignore
  }
  return initial;
}

function tokenize(text: string): Set<string> {
  return new Set(
    (text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 2)
  );
}

function extractRefFeatures(text: string, url?: string) {
  const lower = (text || '').toLowerCase();
  let roleCategory = 'Principal';
  if (lower.includes('trustee') || lower.includes('trust')) roleCategory = 'Trustee';
  else if (lower.includes('director')) roleCategory = 'Director';
  else if (lower.includes('founder') || lower.includes('ceo') || lower.includes('edupreneur')) roleCategory = 'Edupreneur';
  else if (lower.includes('consultant') || lower.includes('advisor')) roleCategory = 'Consultant';

  const cities = ['new delhi', 'bengaluru', 'mumbai', 'kolkata', 'pune', 'hyderabad', 'chennai', 'gurugram', 'chandigarh', 'singapore', 'london', 'dubai', 'sydney'];
  const matchedCity = cities.find((c) => lower.includes(c)) || 'India';
  const matchedKeywords = EDUCATION_KEYWORDS.filter((k) => lower.includes(k));
  const expMatch = lower.match(/(\d{1,2})\+?\s*years?/);
  const expYears = expMatch ? parseInt(expMatch[1], 10) : 15;

  const firstSentence = (text || '').split(/[.!?]/)[0]?.trim() || 'Reference Education Leader';
  const nameGuess = firstSentence.split(' is ')[0]?.slice(0, 45) || 'Reference Leader';

  return {
    name: nameGuess,
    roleCategory,
    location: matchedCity.replace(/\b\w/g, (c) => c.toUpperCase()),
    skills: matchedKeywords.length ? matchedKeywords.map((k) => k.toUpperCase()).join(', ') : 'K-12 Leadership, Curriculum Design',
    experience_years: expYears,
    profile_url: url || undefined,
  };
}

function scoreCandidate(refText: string, refRole: string, refLoc: string, candidate: Profile, weights: NonNullable<DiscoveryRunRequest['weights']>): CandidateResult {
  const refTokens = tokenize(refText);
  const candText = `${candidate.role} ${candidate.organisation} ${candidate.skills || ''} ${candidate.summary || ''} ${candidate.location}`;
  const candTokens = tokenize(candText);

  let overlap = 0;
  refTokens.forEach((t) => {
    if (candTokens.has(t)) overlap++;
  });
  const unionSize = Math.max(1, Math.sqrt(refTokens.size * candTokens.size));
  const semantic = Math.min(98, Math.round(45 + (overlap / unionSize) * 55));

  const roleScore =
    candidate.role_category?.toLowerCase() === refRole.toLowerCase()
      ? 95
      : candidate.role.toLowerCase().includes(refRole.toLowerCase())
      ? 85
      : 65;

  const eduHits = EDUCATION_KEYWORDS.filter((k) => candText.toLowerCase().includes(k) && refText.toLowerCase().includes(k)).length;
  const eduScore = Math.min(98, 60 + eduHits * 10);

  const networkScore = Math.min(98, 45 + Math.round(((candidate.schools_count || 5) / 30) * 53));

  const locTokens = tokenize(refLoc);
  const candLocLower = candidate.location.toLowerCase();
  const locScore =
    Array.from(locTokens).some((t) => candLocLower.includes(t))
      ? 95
      : candLocLower.includes('india') && (refText.toLowerCase().includes('india') || refLoc.toLowerCase().includes('india'))
      ? 78
      : 55;

  const finalScore = Math.round(
    semantic * weights.semantic_weight +
      roleScore * weights.role_weight +
      eduScore * weights.education_weight +
      networkScore * weights.network_weight +
      locScore * weights.location_weight
  );

  const relevanceBand: 'High' | 'Medium' | 'Low' =
    finalScore >= 80 ? 'High' : finalScore >= 60 ? 'Medium' : 'Low';

  const evidenceSnippets = (candidate.evidence || []).map((e) => e.evidence_text).filter(Boolean);

  return {
    candidate,
    scores: {
      semantic_score: semantic,
      role_score: roleScore,
      education_score: eduScore,
      network_score: networkScore,
      location_score: locScore,
      final_score: finalScore,
      relevance_band: relevanceBand,
    },
    explanation: `Aligned on ${candidate.role_category || 'education'} leadership across ${candidate.schools_count || 1} institutions with verified ${candidate.skills?.split(',')[0] || 'K-12'} expertise.`,
    evidence_snippets: evidenceSnippets.length ? evidenceSnippets : [candidate.summary || 'Verified institutional profile'],
  };
}

function runMockDiscoveryInternal(request: DiscoveryRunRequest): DiscoveryRunResponse {
  const weights = request.weights || {
    semantic_weight: 0.45,
    role_weight: 0.20,
    education_weight: 0.15,
    network_weight: 0.10,
    location_weight: 0.10,
  };

  let profiles = getStoredProfiles();
  if (request.role_filter && request.role_filter !== 'all') {
    profiles = profiles.filter((p) => (p.role_category || '').toLowerCase() === request.role_filter!.toLowerCase());
  }
  if (request.location_filter && request.location_filter !== 'all') {
    profiles = profiles.filter((p) => p.location.toLowerCase().includes(request.location_filter!.toLowerCase()));
  }
  if (request.min_experience) {
    profiles = profiles.filter((p) => p.experience_years >= request.min_experience!);
  }
  if (request.min_schools) {
    profiles = profiles.filter((p) => (p.schools_count || 1) >= request.min_schools!);
  }

  const refText = request.reference_text || request.reference_url || 'CBSE School Principal & Curriculum Reform Leader in India';
  const refFeat = extractRefFeatures(refText, request.reference_url);

  const ranked = profiles
    .map((p) => scoreCandidate(refText, refFeat.roleCategory, refFeat.location, p, weights))
    .sort((a, b) => b.scores.final_score - a.scores.final_score)
    .slice(0, request.top_k || 25);

  return {
    run_id: `run_${Date.now().toString(36)}`,
    status: 'completed',
    reference_profile_name: refFeat.name,
    reference_summary: refText.slice(0, 180),
    created_at: new Date().toISOString(),
    total_candidates_analyzed: profiles.length,
    top_candidates: ranked,
    parameters: {
      role_filter: request.role_filter || 'all',
      location_filter: request.location_filter || 'all',
      min_experience: request.min_experience || 0,
      min_schools: request.min_schools || 1,
      mode: 'client-side-demo',
    },
  };
}

function getStoredRuns(): DiscoveryRunResponse[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.runs);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  const initialRun = runMockDiscoveryInternal({
    reference_input_type: 'text',
    reference_text: 'Dr. Rajesh K. Sharma is a Senior Educational Advisor and former Principal with 24 years leading CBSE schools, mentoring 18+ affiliated campuses on curriculum reforms and board accreditation.',
    top_k: 15,
  });
  initialRun.run_id = 'demo_run_01';
  initialRun.reference_profile_name = 'Dr. Rajesh K. Sharma (CBSE Advisor)';
  initialRun.created_at = '2026-11-11T10:15:00Z';
  const runs = [initialRun];
  try {
    localStorage.setItem(STORAGE_KEYS.runs, JSON.stringify(runs));
  } catch {
    // ignore
  }
  return runs;
}

export const mockBackend = {
  async fetchHealth() {
    return { status: 'ok', mode: 'static-demo' };
  },

  async fetchProfiles(params?: { search?: string; category?: string; location?: string; limit?: number }): Promise<Profile[]> {
    let list = getStoredProfiles();
    if (params?.search) {
      const q = params.search.toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.role.toLowerCase().includes(q) ||
          p.organisation.toLowerCase().includes(q) ||
          (p.skills || '').toLowerCase().includes(q)
      );
    }
    if (params?.category && params.category !== 'all') {
      list = list.filter((p) => (p.role_category || '').toLowerCase() === params.category!.toLowerCase());
    }
    if (params?.location && params.location !== 'all') {
      list = list.filter((p) => p.location.toLowerCase().includes(params.location!.toLowerCase()));
    }
    if (params?.limit) {
      list = list.slice(0, params.limit);
    }
    return list;
  },

  async fetchProfileById(id: string): Promise<Profile> {
    const found = getStoredProfiles().find((p) => p.id === id);
    if (!found) throw new Error(`Profile ${id} not found`);
    return found;
  },

  async analyzeProfileText(rawText: string, profileUrl?: string): Promise<ProfileAnalyzeResponse> {
    const feat = extractRefFeatures(rawText, profileUrl);
    return {
      extracted_profile: {
        id: 'ref_preview',
        name: feat.name,
        role: `${feat.roleCategory} / Education Strategist`,
        organisation: 'Referenced Institution',
        location: feat.location,
        experience_years: feat.experience_years,
        role_category: feat.roleCategory,
        schools_count: 10,
        skills: feat.skills,
        summary: rawText || `Reference URL: ${profileUrl}`,
        profile_url: profileUrl,
        verification_status: 'verified',
      },
      identified_evidence: [
        {
          evidence_text: rawText.slice(0, 160) || `Provided profile reference URL: ${profileUrl}`,
          source_url: profileUrl,
          source_type: profileUrl ? 'reference_url' : 'user_submitted_bio',
        },
      ],
      missing_fields: profileUrl ? [] : ['profile_url'],
      confidence_score: 0.94,
      traceability_note: 'Client-side deterministic feature extraction active (GitHub Pages Demo Mode).',
    };
  },

  async runDiscovery(request: DiscoveryRunRequest): Promise<DiscoveryRunResponse> {
    const res = runMockDiscoveryInternal(request);
    const runs = getStoredRuns();
    runs.unshift(res);
    try {
      localStorage.setItem(STORAGE_KEYS.runs, JSON.stringify(runs.slice(0, 10)));
    } catch {
      // ignore
    }
    return res;
  },

  async fetchDiscoveryRun(runId: string): Promise<DiscoveryRunResponse> {
    const found = getStoredRuns().find((r) => r.run_id === runId);
    if (!found) throw new Error('Discovery run not found');
    return found;
  },

  async fetchRecentDiscoveryRuns() {
    return getStoredRuns().map((r) => ({
      run_id: r.run_id,
      reference_name: r.reference_profile_name,
      reference_query: r.reference_summary,
      status: r.status,
      created_at: r.created_at,
      candidates_count: r.top_candidates.length,
    }));
  },

  async saveProfileToShortlist(profileId: string, notes: string = '') {
    const saved = getStoredSaved();
    const profile = getStoredProfiles().find((p) => p.id === profileId);
    if (!profile) throw new Error('Profile not found');
    if (!saved.some((s) => s.profile.id === profileId)) {
      saved.unshift({
        id: `saved_${profileId}`,
        profile,
        notes,
        saved_at: new Date().toISOString(),
      });
      localStorage.setItem(STORAGE_KEYS.saved, JSON.stringify(saved));
    }
    return { status: 'saved', profile_id: profileId };
  },

  async fetchSavedProfiles(): Promise<SavedProfileItem[]> {
    return getStoredSaved();
  },

  async removeSavedProfile(profileId: string) {
    const saved = getStoredSaved().filter((s) => s.profile.id !== profileId);
    localStorage.setItem(STORAGE_KEYS.saved, JSON.stringify(saved));
    return { status: 'removed', profile_id: profileId };
  },

  async fetchAnalytics(): Promise<AnalyticsOverview> {
    const profiles = getStoredProfiles();
    const runs = getStoredRuns();
    const saved = getStoredSaved();

    const roleDist: Record<string, number> = {};
    const locDist: Record<string, number> = {};
    const expBrackets: Record<string, number> = {
      '0-5 yrs': 0,
      '6-10 yrs': 0,
      '11-15 yrs': 0,
      '16-20 yrs': 0,
      '21+ yrs': 0,
    };

    let expSum = 0;
    let verifiedCount = 0;

    profiles.forEach((p) => {
      const cat = p.role_category || 'Other';
      roleDist[cat] = (roleDist[cat] || 0) + 1;
      locDist[p.location] = (locDist[p.location] || 0) + 1;
      expSum += p.experience_years || 0;
      if (p.verification_status === 'verified') verifiedCount++;

      const e = p.experience_years || 0;
      if (e <= 5) expBrackets['0-5 yrs']++;
      else if (e <= 10) expBrackets['6-10 yrs']++;
      else if (e <= 15) expBrackets['11-15 yrs']++;
      else if (e <= 20) expBrackets['16-20 yrs']++;
      else expBrackets['21+ yrs']++;
    });

    const topLocs = Object.fromEntries(
      Object.entries(locDist)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
    );

    const latestScores = runs[0]?.top_candidates.map((c) => c.scores.final_score) || [];
    const scoreBands = latestScores.length
      ? {
          'High (80-100)': latestScores.filter((s) => s >= 80).length,
          'Medium (60-79)': latestScores.filter((s) => s >= 60 && s < 80).length,
          'Low (<60)': latestScores.filter((s) => s < 60).length,
        }
      : { 'High (80-100)': 8, 'Medium (60-79)': 16, 'Low (<60)': 6 };

    return {
      total_profiles: profiles.length,
      total_discovery_runs: runs.length,
      total_shortlisted: saved.length,
      verified_count: verifiedCount,
      average_experience_years: profiles.length ? Number((expSum / profiles.length).toFixed(1)) : 0,
      role_distribution: roleDist,
      location_distribution: topLocs,
      experience_brackets: expBrackets,
      score_bands: scoreBands,
    };
  },

  async uploadProfilesCSV(file: File) {
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) throw new Error('CSV file must include a header row and at least one profile row');

    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
    const profiles = getStoredProfiles();
    let imported = 0;
    let rejected = 0;

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const getVal = (key: string) => {
        const idx = headers.indexOf(key);
        return idx >= 0 ? cols[idx] || '' : '';
      };
      const name = getVal('name');
      const role = getVal('role');
      if (!name || !role) {
        rejected++;
        continue;
      }
      profiles.push({
        id: `csv_${Date.now()}_${i}`,
        name,
        role,
        organisation: getVal('organisation') || 'Independent',
        location: getVal('location') || 'India',
        experience_years: parseInt(getVal('experience_years') || '10', 10) || 10,
        role_category: getVal('role_category') || 'Consultant',
        schools_count: parseInt(getVal('schools_count') || '1', 10) || 1,
        skills: getVal('skills') || 'K-12 Leadership',
        summary: getVal('summary') || `${role} at ${getVal('organisation') || 'School Network'}`,
        profile_url: getVal('profile_url') || undefined,
        verification_status: 'verified',
      });
      imported++;
    }

    localStorage.setItem(STORAGE_KEYS.profiles, JSON.stringify(profiles));
    return { imported_count: imported, rejected_count: rejected };
  },
};
