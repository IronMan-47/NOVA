export type InfoIntentType = 'weather' | 'web_search';

export interface ParsedInfoIntent {
  isInfoIntent: boolean;
  type?: InfoIntentType;
  query?: string;
  location?: string;
  freshness?: string;
  description?: string;
}

export class InfoCommandRouter {
  public static parse(userPrompt: string): ParsedInfoIntent {
    const text = userPrompt.trim();

    // 1. Weather Intent
    // e.g. "What's the weather like?", "Weather in Tokyo", "Is it raining in Seattle?", "Temperature in Paris", "Forecast for London"
    const isWeather =
      /\b(?:weather|forecast|temperature|humidity|climate)\b/i.test(text) ||
      /\b(?:is\s+it\s+(?:raining|snowing|sunny|cloudy|hot|cold))\b/i.test(text) ||
      /\b(?:will\s+it\s+rain|how\s+cold\s+is\s+it|how\s+hot\s+is\s+it)\b/i.test(text);

    if (isWeather && !/\b(?:api|code|coding|app|application|script|search\s+web)\b/i.test(text)) {
      let location: string | undefined = undefined;

      // Check "weather in <Location>", "forecast for <Location>", "temperature in <Location>"
      const locMatch = text.match(
        /\b(?:in|for|at|around)\s+([a-zA-Z\u0080-\uFFFF\s\.\-]+?)(?:\s+(?:today|tomorrow|right\s+now|currently|this\s+week))?(?:\?|\.|$)/i
      );
      if (locMatch && locMatch[1]) {
        const candidate = locMatch[1].trim();
        // Ignore generic words like "the world", "my area", "here"
        if (!/^(?:the\s+area|here|my\s+city|my\s+location|current\s+location|the\s+sky)$/i.test(candidate)) {
          location = candidate;
        }
      }

      return {
        isInfoIntent: true,
        type: 'weather',
        location,
        description: location ? `Check weather for "${location}"` : 'Check local weather',
      };
    }

    // 2. Web Search & Latest News Intent
    // A. Explicit search prefixes: "Search the web for ...", "Search online for ...", "Google ...", "Look up ... online"
    const explicitSearchMatch = text.match(
      /^(?:search(?:\s+(?:the\s+)?(?:web|internet|online))?(?:\s+for)?|look\s+up(?:\s+online|\s+on\s+the\s+web)?|google)\s+["']?([^"'\n]+?)["']?$/i
    );
    if (explicitSearchMatch && explicitSearchMatch[1]) {
      const query = explicitSearchMatch[1].trim();
      return {
        isInfoIntent: true,
        type: 'web_search',
        query,
        description: `Search the web for "${query}"`,
      };
    }

    // B. Latest news queries: "What is the latest news on/about ...", "Latest news about ...", "Current news regarding ..."
    const newsMatch = text.match(
      /(?:what\s+is\s+the\s+)?(?:latest|recent|current|breaking)\s+news\s+(?:on|about|regarding|for)\s+["']?([^"'\n\?]+?)["']?(?:\?|\.|$)/i
    );
    if (newsMatch && newsMatch[1]) {
      const query = newsMatch[1].trim();
      return {
        isInfoIntent: true,
        type: 'web_search',
        query,
        freshness: 'pw', // Past week for latest news
        description: `Search latest news for "${query}"`,
      };
    }

    // C. Real-time inquiries about recent world events or current status
    // e.g. "Who won the match between ...", "Latest updates on ..."
    const updateMatch = text.match(
      /(?:latest|current|recent)\s+updates?\s+(?:on|about|for)\s+["']?([^"'\n\?]+?)["']?(?:\?|\.|$)/i
    );
    if (updateMatch && updateMatch[1]) {
      const query = updateMatch[1].trim();
      return {
        isInfoIntent: true,
        type: 'web_search',
        query,
        freshness: 'pw',
        description: `Search updates on "${query}"`,
      };
    }

    return { isInfoIntent: false };
  }
}
