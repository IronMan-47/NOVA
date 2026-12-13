import { SettingsStore } from '../settingsStore';

export interface WeatherCurrent {
  temperature: number;
  apparentTemperature: number;
  relativeHumidity: number;
  windSpeed: number;
  weatherCode: number;
  weatherDescription: string;
  precipitation: number;
}

export interface WeatherDaily {
  date: string;
  weatherCode: number;
  weatherDescription: string;
  tempMax: number;
  tempMin: number;
  precipitation: number;
}

export interface WeatherResult {
  success: boolean;
  locationName: string;
  country: string;
  current?: WeatherCurrent;
  daily?: WeatherDaily[];
  formattedReport?: string;
  spokenSummary?: string;
  isAmbiguous?: boolean;
  ambiguousCandidates?: string[];
  error?: string;
}

/**
 * WMO Weather interpretation codes (WW)
 */
export function getWeatherCodeDescription(code: number): string {
  switch (code) {
    case 0:
      return 'Clear sky';
    case 1:
      return 'Mainly clear';
    case 2:
      return 'Partly cloudy';
    case 3:
      return 'Overcast';
    case 45:
      return 'Fog';
    case 48:
      return 'Depositing rime fog';
    case 51:
      return 'Light drizzle';
    case 53:
      return 'Moderate drizzle';
    case 55:
      return 'Dense drizzle';
    case 56:
      return 'Light freezing drizzle';
    case 57:
      return 'Dense freezing drizzle';
    case 61:
      return 'Slight rain';
    case 63:
      return 'Moderate rain';
    case 65:
      return 'Heavy rain';
    case 66:
      return 'Light freezing rain';
    case 67:
      return 'Heavy freezing rain';
    case 71:
      return 'Slight snowfall';
    case 73:
      return 'Moderate snowfall';
    case 75:
      return 'Heavy snowfall';
    case 77:
      return 'Snow grains';
    case 80:
      return 'Slight rain showers';
    case 81:
      return 'Moderate rain showers';
    case 82:
      return 'Violent rain showers';
    case 85:
      return 'Slight snow showers';
    case 86:
      return 'Heavy snow showers';
    case 95:
      return 'Thunderstorm';
    case 96:
      return 'Thunderstorm with slight hail';
    case 99:
      return 'Thunderstorm with heavy hail';
    default:
      return 'Clear';
  }
}

export class WeatherService {
  private static instance: WeatherService;
  private settingsStore: SettingsStore;

  private constructor() {
    this.settingsStore = SettingsStore.getInstance();
  }

  public static getInstance(): WeatherService {
    if (!WeatherService.instance) {
      WeatherService.instance = new WeatherService();
    }
    return WeatherService.instance;
  }

  public getDefaultLocation(): string {
    return this.settingsStore.get('weather_default_location') || 'New Delhi';
  }

  public setDefaultLocation(location: string): void {
    const trimmed = location.trim();
    if (trimmed) {
      this.settingsStore.set('weather_default_location', trimmed);
    }
  }

  public async getWeather(requestedLocation?: string): Promise<WeatherResult> {
    const loc = (requestedLocation && requestedLocation.trim()) || this.getDefaultLocation();
    const timeoutMs = this.settingsStore.get('weather_timeout_ms') || 8000;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      // 1. Geocode location via Open-Meteo Geocoding API (fetching up to 5 results to detect ambiguity)
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        loc
      )}&count=5&language=en&format=json`;

      let geoRes: Response;
      try {
        geoRes = await fetch(geoUrl, { signal: controller.signal });
      } catch (err: any) {
        if (err.name === 'AbortError') {
          return {
            success: false,
            locationName: loc,
            country: '',
            error: `Weather request timed out after ${timeoutMs}ms.`,
          };
        }
        throw err;
      }

      if (!geoRes.ok) {
        return {
          success: false,
          locationName: loc,
          country: '',
          error: `Geocoding request failed with status ${geoRes.status}`,
        };
      }

      const geoData = await geoRes.json();
      const results = geoData.results || [];
      if (results.length === 0) {
        return {
          success: false,
          locationName: loc,
          country: '',
          error: `Location "${loc}" was not found. Please check spelling or specify the region/country.`,
        };
      }

      // 2. Ambiguity Detection: Check if multiple distinct locations match and user didn't specify region/country
      const distinctCandidates = results.filter((r: any, idx: number, arr: any[]) => {
        const full = `${r.name}, ${r.admin1 || ''}, ${r.country || ''}`.toLowerCase();
        return arr.findIndex((x: any) => `${x.name}, ${x.admin1 || ''}, ${x.country || ''}`.toLowerCase() === full) === idx;
      });

      // If user provided a short single-word query that matches multiple different countries/regions
      const queryHasRegionSpecifier = loc.includes(',') || loc.includes(' ');
      if (!queryHasRegionSpecifier && distinctCandidates.length > 1) {
        const first = distinctCandidates[0];
        const second = distinctCandidates[1];
        const isDifferentRegion = first.country !== second.country || first.admin1 !== second.admin1;

        if (isDifferentRegion) {
          const candidateNames = distinctCandidates.slice(0, 4).map((c: any) =>
            [c.name, c.admin1, c.country].filter(Boolean).join(', ')
          );

          return {
            success: true,
            isAmbiguous: true,
            locationName: loc,
            country: '',
            ambiguousCandidates: candidateNames,
            formattedReport: `Sir, there are multiple locations named "${loc}". Which one would you like?\n\n${candidateNames
              .map((name: string, _i: number) => `• **${name}**`)
              .join('\n')}\n\nPlease specify the city with its region or country (e.g., "${candidateNames[0]}").`,
            spokenSummary: `Sir, there are multiple locations named ${loc}. Please specify which city or country you would like.`,
          };
        }
      }

      const chosenGeo = results[0];
      const lat = chosenGeo.latitude;
      const lon = chosenGeo.longitude;
      const resolvedName = chosenGeo.name;
      const country = chosenGeo.country || '';
      const admin1 = chosenGeo.admin1 || '';

      // 3. Query Open-Meteo Forecast API
      const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`;

      let forecastRes: Response;
      try {
        forecastRes = await fetch(forecastUrl, { signal: controller.signal });
      } catch (err: any) {
        if (err.name === 'AbortError') {
          return {
            success: false,
            locationName: resolvedName,
            country,
            error: `Forecast request timed out after ${timeoutMs}ms.`,
          };
        }
        throw err;
      }

      if (!forecastRes.ok) {
        return {
          success: false,
          locationName: resolvedName,
          country,
          error: `Forecast request failed with status ${forecastRes.status}`,
        };
      }

      const forecastData = await forecastRes.json();
      const cur = forecastData.current;
      const daily = forecastData.daily;

      if (!cur || cur.temperature_2m === undefined) {
        return {
          success: false,
          locationName: resolvedName,
          country,
          error: 'Weather data for this location is currently unavailable from Open-Meteo.',
        };
      }

      const currentDesc = getWeatherCodeDescription(cur.weather_code);
      const currentObj: WeatherCurrent = {
        temperature: Math.round(cur.temperature_2m * 10) / 10,
        apparentTemperature: Math.round((cur.apparent_temperature ?? cur.temperature_2m) * 10) / 10,
        relativeHumidity: cur.relative_humidity_2m ?? 0,
        windSpeed: Math.round((cur.wind_speed_10m ?? 0) * 10) / 10,
        weatherCode: cur.weather_code ?? 0,
        weatherDescription: currentDesc,
        precipitation: cur.precipitation || 0,
      };

      const dailyList: WeatherDaily[] = [];
      if (daily && daily.time && Array.isArray(daily.time)) {
        for (let i = 0; i < Math.min(daily.time.length, 5); i++) {
          dailyList.push({
            date: daily.time[i],
            weatherCode: daily.weather_code?.[i] ?? 0,
            weatherDescription: getWeatherCodeDescription(daily.weather_code?.[i] ?? 0),
            tempMax: Math.round(daily.temperature_2m_max?.[i] ?? currentObj.temperature),
            tempMin: Math.round(daily.temperature_2m_min?.[i] ?? currentObj.temperature),
            precipitation: daily.precipitation_sum?.[i] || 0,
          });
        }
      }

      // Location label
      const locationFull = [resolvedName, admin1, country].filter(Boolean).join(', ');
      const todayDaily = dailyList[0];
      const todayRange = todayDaily ? `${todayDaily.tempMin}°C – ${todayDaily.tempMax}°C` : '';

      // Markdown Presentation
      const lines = [
        `### Current Weather in ${locationFull}`,
        `• **Condition:** ${currentDesc}`,
        `• **Temperature:** **${currentObj.temperature}°C** (Feels like ${currentObj.apparentTemperature}°C)`,
        `• **Humidity:** ${currentObj.relativeHumidity}%`,
        `• **Wind Speed:** ${currentObj.windSpeed} km/h`,
      ];

      if (todayRange) {
        lines.push(`• **Today's Range:** ${todayRange}`);
      }

      if (dailyList.length > 1) {
        lines.push(`\n**Upcoming Forecast:**`);
        for (let i = 1; i < Math.min(dailyList.length, 4); i++) {
          const d = dailyList[i];
          const dObj = new Date(d.date + 'T00:00:00');
          const dayName = dObj.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
          lines.push(`• **${dayName}:** ${d.weatherDescription}, ${d.tempMin}°C to ${d.tempMax}°C`);
        }
      }

      const formattedReport = lines.join('\n');

      // Crisp Piper Spoken Summary
      const spokenSummary = `Sir, it is currently ${Math.round(currentObj.temperature)}°C and ${currentDesc.toLowerCase()} in ${resolvedName}${todayDaily ? ` with a high of ${todayDaily.tempMax}°C today.` : '.'}`;

      return {
        success: true,
        locationName: resolvedName,
        country,
        current: currentObj,
        daily: dailyList,
        formattedReport,
        spokenSummary,
      };
    } catch (err: any) {
      return {
        success: false,
        locationName: loc,
        country: '',
        error: `Weather service error: ${err?.message || err}`,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
