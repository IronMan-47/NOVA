import { describe, it, expect, vi, beforeEach } from 'vitest';
import { InfoCommandRouter } from '../src/services/info/infoCommandRouter';
import { LiveSearchService } from '../electron/search/liveSearchService';
import { SettingsStore } from '../electron/settingsStore';

describe('Google Live Intelligence & Groq Fallback Search Integration', () => {
  describe('Natural Language Web Search Intent Routing', () => {
    it('detects explicit web search queries', () => {
      const res1 = InfoCommandRouter.parse('Search the web for quantum computing advancements');
      expect(res1.isInfoIntent).toBe(true);
      expect(res1.type).toBe('web_search');
      expect(res1.query).toBe('quantum computing advancements');

      const res2 = InfoCommandRouter.parse('Search online for best mechanical keyboards');
      expect(res2.isInfoIntent).toBe(true);
      expect(res2.type).toBe('web_search');
      expect(res2.query).toBe('best mechanical keyboards');

      const res3 = InfoCommandRouter.parse('Google SpaceX Starship launch');
      expect(res3.isInfoIntent).toBe(true);
      expect(res3.type).toBe('web_search');
      expect(res3.query).toBe('SpaceX Starship launch');
    });

    it('identifies latest news queries and applies freshness parameter', () => {
      const news1 = InfoCommandRouter.parse('What is the latest news on artificial intelligence?');
      expect(news1.isInfoIntent).toBe(true);
      expect(news1.type).toBe('web_search');
      expect(news1.query).toBe('artificial intelligence');
      expect(news1.freshness).toBe('pw');

      const news2 = InfoCommandRouter.parse('Latest news about electric vehicles');
      expect(news2.isInfoIntent).toBe(true);
      expect(news2.type).toBe('web_search');
      expect(news2.query).toBe('electric vehicles');
      expect(news2.freshness).toBe('pw');

      const news3 = InfoCommandRouter.parse('Breaking news regarding Mars rover');
      expect(news3.isInfoIntent).toBe(true);
      expect(news3.type).toBe('web_search');
      expect(news3.query).toBe('Mars rover');
      expect(news3.freshness).toBe('pw');
    });
  });

  describe('LiveSearchService Engine & Grounding Logic', () => {
    const service = LiveSearchService.getInstance();

    beforeEach(() => {
      service.removeKeys();
    });

    it('honestly informs the user when Gemini API key is missing in gemini_only mode', async () => {
      service.setProviderMode('gemini_only');
      const res = await service.search('Latest tech news');
      expect(res.success).toBe(false);
      expect(res.error).toContain('Google Gemini API key is not configured');
    });

    it('manages key saving, masking, and removal cleanly', () => {
      const saveRes = service.saveKeys({
        geminiApiKey: 'test-gemini-key-12345',
        groqApiKey: 'gsk-test-groq-key-67890',
      });
      expect(saveRes.success).toBe(true);

      const status = service.getStatus();
      expect(status.geminiConfigured).toBe(true);
      expect(status.groqConfigured).toBe(true);
      expect(status.maskedGeminiKey).toBe('••••••••');
      expect(status.maskedGroqKey).toBe('••••••••');

      service.removeKeys();
      const statusAfter = service.getStatus();
      expect(statusAfter.geminiConfigured).toBe(false);
      expect(statusAfter.groqConfigured).toBe(false);
    });

    it('formats Gemini grounded results with clickable markdown links', async () => {
      service.saveKeys({ geminiApiKey: 'dummy-key' });
      const originalFetch = global.fetch;

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: 'Quantum Advantage Milestone has been achieved by modern researchers in 2026.',
                  },
                ],
              },
              groundingMetadata: {
                groundingChunks: [
                  {
                    web: {
                      title: 'Nature Physics Journal',
                      uri: 'https://nature.com/articles/quantum-2026',
                    },
                  },
                  {
                    web: {
                      title: 'MIT Tech Review',
                      uri: 'https://technologyreview.com/quantum',
                    },
                  },
                ],
              },
            },
          ],
        }),
      } as any);

      try {
        const res = await service.searchWithGemini('Quantum computing breakthrough');
        expect(res.success).toBe(true);
        expect(res.provider).toBe('gemini');
        expect(res.sources.length).toBe(2);
        expect(res.formattedReport).toContain('[Nature Physics Journal](https://nature.com/articles/quantum-2026)');
        expect(res.formattedReport).toContain('[MIT Tech Review](https://technologyreview.com/quantum)');
        expect(res.spokenSummary).toContain('Sir, according to Google Search:');
      } finally {
        global.fetch = originalFetch;
      }
    });

    it('falls back to Groq when Gemini fails in gemini_with_groq_fallback mode', async () => {
      service.saveKeys({
        geminiApiKey: 'bad-gemini-key',
        groqApiKey: 'valid-groq-key',
      });
      service.setProviderMode('gemini_with_groq_fallback');

      const originalFetch = global.fetch;
      global.fetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('generativelanguage.googleapis.com')) {
          return Promise.resolve({
            ok: false,
            status: 429,
            text: async () => 'Rate limit exceeded',
          });
        }
        if (url.includes('api.groq.com')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              choices: [
                {
                  message: {
                    content: 'Groq successfully provided latest market data.',
                  },
                },
              ],
            }),
          });
        }
        return Promise.reject(new Error('Unknown URL'));
      });

      try {
        const res = await service.search('Market trends');
        expect(res.success).toBe(true);
        expect(res.provider).toBe('groq');
        expect(res.text).toContain('Groq successfully provided latest market data');
        expect(res.spokenSummary).toContain('according to Groq live updates');
      } finally {
        global.fetch = originalFetch;
      }
    });
  });
});
