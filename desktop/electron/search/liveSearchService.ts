import { McpCredentialStore } from '../mcp/credentialStore';
import { SettingsStore } from '../settingsStore';

export interface GroundingSource {
  title: string;
  url: string;
  snippet?: string;
}

export interface LiveSearchResult {
  success: boolean;
  query: string;
  provider: 'gemini' | 'groq';
  text: string;
  sources: GroundingSource[];
  formattedReport: string;
  spokenSummary: string;
  error?: string;
}

export class LiveSearchService {
  private static instance: LiveSearchService;
  private credentialStore: McpCredentialStore;
  private settingsStore: SettingsStore;

  private constructor() {
    this.credentialStore = McpCredentialStore.getInstance();
    this.settingsStore = SettingsStore.getInstance();
  }

  public static getInstance(): LiveSearchService {
    if (!LiveSearchService.instance) {
      LiveSearchService.instance = new LiveSearchService();
    }
    return LiveSearchService.instance;
  }

  public getStatus(): {
    geminiConfigured: boolean;
    groqConfigured: boolean;
    maskedGeminiKey: string;
    maskedGroqKey: string;
    providerMode: 'gemini_only' | 'gemini_with_groq_fallback' | 'groq_only';
  } {
    const geminiKey = this.credentialStore.getCredential('gemini_api_key');
    const groqKey = this.credentialStore.getCredential('groq_api_key');
    const providerMode =
      (this.settingsStore.get('search_provider_mode') as 'gemini_only' | 'gemini_with_groq_fallback' | 'groq_only') ||
      'gemini_only';

    return {
      geminiConfigured: Boolean(geminiKey && geminiKey.trim()),
      groqConfigured: Boolean(groqKey && groqKey.trim()),
      maskedGeminiKey: geminiKey ? '••••••••' : '',
      maskedGroqKey: groqKey ? '••••••••' : '',
      providerMode,
    };
  }

  public saveKeys(keys: { geminiApiKey?: string; groqApiKey?: string }): { success: boolean; message: string } {
    if (keys.geminiApiKey !== undefined) {
      const trimmed = keys.geminiApiKey.trim();
      if (trimmed) {
        this.credentialStore.setCredential('gemini_api_key', trimmed);
      } else {
        this.credentialStore.removeCredential('gemini_api_key');
      }
    }

    if (keys.groqApiKey !== undefined) {
      const trimmed = keys.groqApiKey.trim();
      if (trimmed) {
        this.credentialStore.setCredential('groq_api_key', trimmed);
      } else {
        this.credentialStore.removeCredential('groq_api_key');
      }
    }

    return {
      success: true,
      message: 'Search credentials saved securely via Windows DPAPI safeStorage.',
    };
  }

  public setProviderMode(mode: 'gemini_only' | 'gemini_with_groq_fallback' | 'groq_only'): void {
    this.settingsStore.set('search_provider_mode', mode);
  }

  public removeKeys(): { success: boolean } {
    this.credentialStore.removeCredential('gemini_api_key');
    this.credentialStore.removeCredential('groq_api_key');
    return { success: true };
  }

  /**
   * Primary Search Engine: Google Gemini API with Google Search Grounding
   */
  public async searchWithGemini(query: string, timeoutMs = 15000): Promise<LiveSearchResult> {
    const apiKey =
      this.credentialStore.getCredential('gemini_api_key') ||
      (process.env.VITEST ? process.env.GEMINI_API_KEY : undefined);

    if (!apiKey) {
      return {
        success: false,
        query,
        provider: 'gemini',
        text: '',
        sources: [],
        formattedReport: '',
        spokenSummary: '',
        error:
          'Sir, Google Gemini API key is not configured. Please add your Gemini API key in Settings > Integrations to enable real-time search with Google Search grounding.',
      };
    }

    const model = this.settingsStore.get('gemini_model') || 'gemini-2.5-flash';
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const payload = {
        contents: [
          {
            role: 'user',
            parts: [{ text: `Answer this query accurately with up-to-date facts and news: ${query}` }],
          },
        ],
        tools: [
          {
            google_search: {},
          },
        ],
        systemInstruction: {
          parts: [
            {
              text: 'You are NOVA (Neural Orchestration and Virtual Assistant), an elite desktop AI assistant. Provide concise, high-signal, up-to-date answers. Ground your response using Google Search results and provide clear factual summaries.',
            },
          ],
        },
      };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errBody = await res.text();
        return {
          success: false,
          query,
          provider: 'gemini',
          text: '',
          sources: [],
          formattedReport: '',
          spokenSummary: '',
          error: `Gemini API error (${res.status}): ${errBody}`,
        };
      }

      const data = await res.json();
      const candidate = data.candidates?.[0];
      if (!candidate) {
        return {
          success: false,
          query,
          provider: 'gemini',
          text: '',
          sources: [],
          formattedReport: '',
          spokenSummary: '',
          error: 'No answer generated by Gemini.',
        };
      }

      const answerText = candidate.content?.parts?.[0]?.text || '';
      const grounding = candidate.groundingMetadata;

      // Parse grounding sources
      const sources: GroundingSource[] = [];
      if (grounding?.groundingChunks && Array.isArray(grounding.groundingChunks)) {
        for (const chunk of grounding.groundingChunks) {
          if (chunk.web?.uri) {
            sources.push({
              title: chunk.web.title || new URL(chunk.web.uri).hostname,
              url: chunk.web.uri,
            });
          }
        }
      }

      // Format clean report with markdown and clickable links
      const reportLines: string[] = [
        `### Google Live Intelligence: ${query}`,
        answerText.trim(),
      ];

      if (sources.length > 0) {
        reportLines.push(`\n**Sources & Grounding References:**`);
        // Deduplicate sources by URL
        const seenUrls = new Set<string>();
        let count = 1;
        for (const s of sources) {
          if (!seenUrls.has(s.url)) {
            seenUrls.add(s.url);
            reportLines.push(`${count++}. [${s.title}](${s.url})`);
            if (count > 5) break;
          }
        }
      }

      const formattedReport = reportLines.join('\n\n');

      // Crisp spoken summary (first 1-2 sentences)
      const firstSentence = answerText.split(/(?<=[.?!])\s+/)[0] || answerText;
      const spokenSummary = `Sir, according to Google Search: ${firstSentence.substring(0, 200)}.`;

      return {
        success: true,
        query,
        provider: 'gemini',
        text: answerText,
        sources,
        formattedReport,
        spokenSummary,
      };
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return {
          success: false,
          query,
          provider: 'gemini',
          text: '',
          sources: [],
          formattedReport: '',
          spokenSummary: '',
          error: `Gemini Search request timed out after ${timeoutMs}ms.`,
        };
      }
      return {
        success: false,
        query,
        provider: 'gemini',
        text: '',
        sources: [],
        formattedReport: '',
        spokenSummary: '',
        error: `Gemini Search error: ${err?.message || err}`,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Secondary Fallback: Groq Search (openai/gpt-oss-20b)
   */
  public async searchWithGroq(query: string, timeoutMs = 15000): Promise<LiveSearchResult> {
    const apiKey =
      this.credentialStore.getCredential('groq_api_key') ||
      (process.env.VITEST ? process.env.GROQ_API_KEY : undefined);

    if (!apiKey) {
      return {
        success: false,
        query,
        provider: 'groq',
        text: '',
        sources: [],
        formattedReport: '',
        spokenSummary: '',
        error:
          'Sir, Groq API key is not configured. Please add your Groq API key in Settings > Integrations as secondary fallback.',
      };
    }

    const model = this.settingsStore.get('groq_model') || 'openai/gpt-oss-20b';
    const endpoint = 'https://api.groq.com/openai/v1/chat/completions';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const payload = {
        model,
        messages: [
          {
            role: 'system',
            content:
              'You are NOVA, an elite AI assistant. Provide concise, accurate real-time information and latest updates for the user query.',
          },
          {
            role: 'user',
            content: `Please provide current information and updates on: ${query}`,
          },
        ],
        temperature: 0.2,
      };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errBody = await res.text();
        return {
          success: false,
          query,
          provider: 'groq',
          text: '',
          sources: [],
          formattedReport: '',
          spokenSummary: '',
          error: `Groq API error (${res.status}): ${errBody}`,
        };
      }

      const data = await res.json();
      const messageContent = data.choices?.[0]?.message?.content || '';

      const formattedReport = [
        `### Live Intelligence (Groq Backup): ${query}`,
        messageContent.trim(),
      ].join('\n\n');

      const firstSentence = messageContent.split(/(?<=[.?!])\s+/)[0] || messageContent;
      const spokenSummary = `Sir, according to Groq live updates: ${firstSentence.substring(0, 200)}.`;

      return {
        success: true,
        query,
        provider: 'groq',
        text: messageContent,
        sources: [],
        formattedReport,
        spokenSummary,
      };
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return {
          success: false,
          query,
          provider: 'groq',
          text: '',
          sources: [],
          formattedReport: '',
          spokenSummary: '',
          error: `Groq search request timed out after ${timeoutMs}ms.`,
        };
      }
      return {
        success: false,
        query,
        provider: 'groq',
        text: '',
        sources: [],
        formattedReport: '',
        spokenSummary: '',
        error: `Groq search error: ${err?.message || err}`,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Unified Search Dispatcher honoring provider modes:
   * 'gemini_only' | 'gemini_with_groq_fallback' | 'groq_only'
   */
  public async search(query: string): Promise<LiveSearchResult> {
    const mode =
      (this.settingsStore.get('search_provider_mode') as 'gemini_only' | 'gemini_with_groq_fallback' | 'groq_only') ||
      'gemini_only';

    if (mode === 'groq_only') {
      return await this.searchWithGroq(query);
    }

    if (mode === 'gemini_only') {
      return await this.searchWithGemini(query);
    }

    // gemini_with_groq_fallback
    const geminiResult = await this.searchWithGemini(query);
    if (geminiResult.success) {
      return geminiResult;
    }

    console.log(
      `[LiveSearchService] Gemini Search failed (${geminiResult.error}). Engaging Groq fallback.`
    );
    const groqResult = await this.searchWithGroq(query);
    if (groqResult.success) {
      return groqResult;
    }

    // Return the primary Gemini error if both failed
    return geminiResult;
  }
}
