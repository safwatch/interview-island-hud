import type { ExtensionSettings, InterviewProfile } from './types';

export const STORAGE_KEY = 'interview_island_settings_v2';
const LEGACY_STORAGE_KEY = 'interview_island_settings_v1';

const SAMPLE_CV_SUMMARY = [
  '- Senior Software Engineer with experience shipping production React, TypeScript, Next.js, and Node.js applications.',
  '- Track record optimizing Core Web Vitals (LCP < 2.5s, low CLS), building accessible design systems, and collaborating in remote cross-functional teams.',
  '- Replace this placeholder in Control Center -> Profiles with your own real projects and metrics.',
].join('\n');

export const DEFAULT_PROFILES: InterviewProfile[] = [
  {
    id: 'one-way-video',
    name: 'One-Way Video (Default)',
    company: 'Target Company',
    role: 'Senior Frontend / Full-Stack Engineer',
    platform: 'hireflix',
    language: 'en',
    style: 'concise',
    context:
      'One-way video interview. Keep answers natural, structured, confident, and under 60-90 seconds spoken. Emphasize product ownership, clean architecture, and async collaboration.',
    cvHighlights: SAMPLE_CV_SUMMARY,
  },
  {
    id: 'live-zoom',
    name: 'Live Call (Zoom / Meet)',
    company: 'Target Company',
    role: 'Senior Software Engineer',
    platform: 'zoom',
    language: 'en',
    style: 'star',
    context:
      'Live technical & behavioral interview. Focus on crisp STAR stories, scalability, debugging complex production regressions, and clear engineering communication.',
    cvHighlights: SAMPLE_CV_SUMMARY,
  },
  {
    id: 'cue-cards-mode',
    name: 'Cue Cards (Anti-Reading)',
    company: 'Target Company',
    role: 'Software Engineer',
    platform: 'general',
    language: 'en',
    style: 'cues',
    context:
      'Ultra-short 3-6 word memory triggers only so the speaker maintains natural eye contact with the camera without reading full sentences.',
    cvHighlights: SAMPLE_CV_SUMMARY,
  },
];

export const DEFAULT_SETTINGS: ExtensionSettings = {
  llm: {
    provider: 'openbot-bridge',
    openbotBridgeUrl: 'http://127.0.0.1:4177/v1',
    openbotAgent: 'auto',
    geminiApiKey: '',
    geminiModel: 'gemini-3.5-flash-lite',
    openaiBaseUrl: 'https://api.openai.com/v1',
    openaiApiKey: '',
    openaiModel: 'gpt-4o-mini',
    temperature: 0.4,
  },
  appearance: {
    fontSize: 16,
    islandWidth: 580,
    maxBodyHeight: 370,
    opacity: 0.94,
    autoScrollSpeed: 28,
    highContrast: true,
    showQuestionHeader: true,
    narrowMode: true,
    offsetX: 0,
    offsetY: 8,
  },
  profiles: DEFAULT_PROFILES,
  activeProfileId: 'one-way-video',
  siteStates: {},
  defaultEnabledOnNewSites: false,
  speechLang: 'en-US',
};

function mergeSettings(raw: Partial<ExtensionSettings> | undefined): ExtensionSettings {
  if (!raw) return structuredClone(DEFAULT_SETTINGS);
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    llm: {
      ...DEFAULT_SETTINGS.llm,
      ...(raw.llm ?? {}),
    },
    appearance: {
      ...DEFAULT_SETTINGS.appearance,
      ...(raw.appearance ?? {}),
    },
    profiles:
      Array.isArray(raw.profiles) && raw.profiles.length > 0
        ? raw.profiles
        : structuredClone(DEFAULT_PROFILES),
    siteStates: raw.siteStates ?? {},
  };
}

export async function loadSettings(): Promise<ExtensionSettings> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    try {
      const local = localStorage.getItem(STORAGE_KEY);
      if (local) return mergeSettings(JSON.parse(local));
      const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy) {
        const parsed = JSON.parse(legacy) as Partial<ExtensionSettings>;
        // Preserve user's LLM config/appearance while upgrading default profiles with full Master Portfolio Bank CV
        const migrated = mergeSettings({ ...parsed, profiles: undefined });
        localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
        return migrated;
      }
      return structuredClone(DEFAULT_SETTINGS);
    } catch {
      return structuredClone(DEFAULT_SETTINGS);
    }
  }
  const result = await chrome.storage.local.get([STORAGE_KEY, LEGACY_STORAGE_KEY]);
  if (result[STORAGE_KEY]) {
    return mergeSettings(result[STORAGE_KEY] as Partial<ExtensionSettings>);
  }
  if (result[LEGACY_STORAGE_KEY]) {
    const legacy = result[LEGACY_STORAGE_KEY] as Partial<ExtensionSettings>;
    const migrated = mergeSettings({ ...legacy, profiles: undefined });
    await chrome.storage.local.set({ [STORAGE_KEY]: migrated });
    return migrated;
  }
  return structuredClone(DEFAULT_SETTINGS);
}

export async function saveSettings(settings: ExtensionSettings): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    return;
  }
  await chrome.storage.local.set({ [STORAGE_KEY]: settings });
}

export async function updateSettings(
  updater: (current: ExtensionSettings) => ExtensionSettings,
): Promise<ExtensionSettings> {
  const current = await loadSettings();
  const next = updater(current);
  await saveSettings(next);
  return next;
}

export function getActiveProfile(settings: ExtensionSettings, profileId?: string): InterviewProfile {
  const targetId = profileId ?? settings.activeProfileId;
  return (
    settings.profiles.find((p) => p.id === targetId) ??
    settings.profiles[0] ??
    DEFAULT_PROFILES[0]
  );
}
