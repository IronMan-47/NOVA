import { describe, it, expect, vi, beforeEach } from 'vitest';
import { InfoCommandRouter } from '../src/services/info/infoCommandRouter';
import {
  WeatherService,
  getWeatherCodeDescription,
} from '../electron/weather/weatherService';

describe('Phase 2: Weather Integration (Open-Meteo)', () => {
  describe('Natural Language Weather Intent Routing', () => {
    it('identifies local weather queries without explicit location', () => {
      const res1 = InfoCommandRouter.parse("What's the weather like?");
      expect(res1.isInfoIntent).toBe(true);
      expect(res1.type).toBe('weather');
      expect(res1.location).toBeUndefined();

      const res2 = InfoCommandRouter.parse('How is the weather today?');
      expect(res2.isInfoIntent).toBe(true);
      expect(res2.type).toBe('weather');

      const res3 = InfoCommandRouter.parse('Current temperature');
      expect(res3.isInfoIntent).toBe(true);
      expect(res3.type).toBe('weather');
    });

    it('extracts explicit target locations accurately', () => {
      const resTokyo = InfoCommandRouter.parse('What is the weather in Tokyo?');
      expect(resTokyo.isInfoIntent).toBe(true);
      expect(resTokyo.type).toBe('weather');
      expect(resTokyo.location).toBe('Tokyo');

      const resLondon = InfoCommandRouter.parse('Is it raining in London right now?');
      expect(resLondon.isInfoIntent).toBe(true);
      expect(resLondon.type).toBe('weather');
      expect(resLondon.location).toBe('London');

      const resParis = InfoCommandRouter.parse('Forecast for Paris tomorrow');
      expect(resParis.isInfoIntent).toBe(true);
      expect(resParis.type).toBe('weather');
      expect(resParis.location).toBe('Paris');
    });
  });

  describe('WMO Weather Code Interpretation & Service Logic', () => {
    it('accurately maps WMO weather codes to human-readable descriptions', () => {
      expect(getWeatherCodeDescription(0)).toBe('Clear sky');
      expect(getWeatherCodeDescription(1)).toBe('Mainly clear');
      expect(getWeatherCodeDescription(2)).toBe('Partly cloudy');
      expect(getWeatherCodeDescription(3)).toBe('Overcast');
      expect(getWeatherCodeDescription(45)).toBe('Fog');
      expect(getWeatherCodeDescription(61)).toBe('Slight rain');
      expect(getWeatherCodeDescription(65)).toBe('Heavy rain');
      expect(getWeatherCodeDescription(71)).toBe('Slight snowfall');
      expect(getWeatherCodeDescription(95)).toBe('Thunderstorm');
    });

    it('manages default location persistence', () => {
      const service = WeatherService.getInstance();
      expect(service.getDefaultLocation()).toBeDefined();

      service.setDefaultLocation('Bengaluru');
      expect(service.getDefaultLocation()).toBe('Bengaluru');

      // Reset to New Delhi
      service.setDefaultLocation('New Delhi');
      expect(service.getDefaultLocation()).toBe('New Delhi');
    });

    it('executes live Open-Meteo weather fetch and returns structured Celsius report', async () => {
      const service = WeatherService.getInstance();
      const res = await service.getWeather('New Delhi');

      expect(res.success).toBe(true);
      expect(res.locationName).toBe('New Delhi');
      expect(res.country).toBe('India');
      expect(res.current).toBeDefined();
      expect(typeof res.current?.temperature).toBe('number');
      expect(res.current?.weatherDescription).toBeDefined();
      expect(res.formattedReport).toContain('Current Weather in New Delhi');
      expect(res.formattedReport).toContain('°C');
      expect(res.spokenSummary).toContain('Sir, it is currently');
    });

    it('honestly reports error for non-existent locations', async () => {
      const service = WeatherService.getInstance();
      const res = await service.getWeather('XyZ123FakeNonExistentCity999');

      expect(res.success).toBe(false);
      expect(res.error).toContain('not found');
    });

    it('detects ambiguous locations and prompts the user to clarify', async () => {
      const service = WeatherService.getInstance();
      const originalFetch = global.fetch;

      global.fetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('geocoding-api.open-meteo.com')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              results: [
                { name: 'Paris', admin1: 'Ile-de-France', country: 'France', latitude: 48.85, longitude: 2.35 },
                { name: 'Paris', admin1: 'Texas', country: 'United States', latitude: 33.66, longitude: -95.55 },
              ],
            }),
          });
        }
        return Promise.reject(new Error('Unknown'));
      });

      try {
        const res = await service.getWeather('Paris');
        expect(res.isAmbiguous).toBe(true);
        expect(res.ambiguousCandidates).toBeDefined();
        expect(res.ambiguousCandidates?.length).toBeGreaterThanOrEqual(2);
        expect(res.formattedReport).toContain('multiple locations named "Paris"');
        expect(res.formattedReport).toContain('Paris, Ile-de-France, France');
        expect(res.formattedReport).toContain('Paris, Texas, United States');
      } finally {
        global.fetch = originalFetch;
      }
    });
  });
});
