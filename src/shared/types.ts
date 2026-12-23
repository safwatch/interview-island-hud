export type ProviderType = 'openbot-bridge' | 'gemini' | 'openai-compatible';

export type ResponseStyle = 'cues' | 'concise' | 'star' | 'technical' | 'conversational';
export type AnswerLanguage = 'en' | 'id' | 'bilingual';

export interface LLMConfig {
  provider: ProviderType;
  openbotBridgeUrl: string;
  openbotAgent: string;
  geminiApiKey: string;
  geminiModel: string;
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;
  temperature: number;
}

export interface InterviewProfile {
  id: string;
  name: string;
  company: string;
  role: string;
  platform: 'hireflix' | 'zoom' | 'general';
  language: AnswerLanguage;
  style: ResponseStyle;
  context: string;
  cvHighlights: string;
}

export interface AppearanceConfig {
  fontSize: number; // px (14 - 24)
  islandWidth: number; // px (460 - 760)
  maxBodyHeight: number; // px (220 - 520)
  opacity: number; // 0.72 - 0.98
  autoScrollSpeed: number; // px per second (12 - 70)
  highContrast: boolean;
  showQuestionHeader: boolean;
  narrowMode: boolean;
  offsetX: number; // horizontal nudge in px from center
  offsetY: number; // top offset in px (4 - 64)
}

export interface ExtensionSettings {
  llm: LLMConfig;
  appearance: AppearanceConfig;
  profiles: InterviewProfile[];
  activeProfileId: string;
  siteStates: Record<string, boolean>; // hostname -> enabled
  defaultEnabledOnNewSites: boolean;
  speechLang: 'en-US' | 'id-ID';
}

export interface AskPayload {
  question: string;
  modifier?: 'cues' | 'shorter' | 'star' | 'technical' | 'example' | null;
  previousAnswer?: string;
  profileId?: string;
}

export type StreamMessageFromBg =
  | { type: 'START'; requestId: string; model: string }
  | { type: 'CHUNK'; requestId: string; delta: string }
  | { type: 'DONE'; requestId: string; latencyMs: number }
  | { type: 'ERROR'; requestId: string; error: string };

export type StreamMessageToBg =
  | { type: 'ASK'; requestId: string; payload: AskPayload }
  | { type: 'ABORT'; requestId: string };

export type RuntimeCommandMessage =
  | { type: 'TOGGLE_ISLAND' }
  | { type: 'SET_SITE_ENABLED'; enabled: boolean }
  | { type: 'READ_PAGE_AND_ASK' }
  | { type: 'ASK_SELECTION'; text: string }
  | { type: 'TEST_CONNECTION'; llm: LLMConfig }
  | { type: 'GET_SITE_STATUS' }
  | { type: 'LAUNCH_DESKTOP_HUD' };
