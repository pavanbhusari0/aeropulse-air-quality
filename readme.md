# AeroPulse — Urban Air Quality Assistant

A zero-dependency interactive web application for monitoring urban air quality, exploring 24-hour pollutant forecasts, receiving personalized health guidance, comparing global watchlist cities, and querying an AI air-quality assistant.

## Features

- **Live City AQI & Pollutant Breakdown**: Real-time US AQI, EU AQI, dominant pollutant detection, and concentrations for `PM2.5`, `PM10`, `NO₂`, `O₃`, `SO₂`, and `CO` compared against WHO guidelines.
- **Free Public APIs + Offline Fallback**: Uses [Open-Meteo Air Quality](https://open-meteo.com/en/docs/air-quality-api) and [Open-Meteo Geocoding](https://open-meteo.com/en/docs/geocoding-api) (no API keys required), with deterministic diurnal fallback telemetry if offline.
- **24-Hour Forecast & Clean-Air Window Finder**: Interactive SVG chart supporting `US AQI`, `PM2.5`, `PM10`, `NO₂`, and `O₃`, highlighting the cleanest 2-hour window of the day.
- **Personalized Health & Activity Guidance**: Dynamic recommendations for Outdoor Exercise, Commuting, Window Ventilation, and Mask/Respirator usage across 4 profiles (*General Public*, *Runner / Cyclist*, *Asthma / Sensitive*, *Children & Elderly*).
- **Interactive Global & Urban Map**: Leaflet map with color-coded AQI markers (plus an automatic offline SVG world map fallback).
- **Multi-City Watchlist & Pollution Alerts**: Side-by-side comparison table with customizable US AQI alert threshold, alert banner, and optional desktop notifications.
- **Context-Aware AI Assistant**: Works immediately offline/keyless using a built-in telemetry reasoning engine, with an optional **Settings → Google Gemini API Key** setting for live LLM responses grounded in current city telemetry.

## How to Run

### Option 1: Double-click `start.bat` (Windows)
Runs the built-in PowerShell static server (`serve.ps1`) on `http://localhost:8080` and opens your browser. No Node.js or Python installation required.

### Option 2: Open `index.html` directly
All scripts use classic browser loading, so you can also open `index.html` directly in Chrome, Edge, or Firefox.
