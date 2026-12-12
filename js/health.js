(function (global) {
  'use strict';

  const PROFILE_OFFSETS = {
    general: { label: 'General Public', cautionAt: 101, avoidAt: 151 },
    athlete: { label: 'Runner / Cyclist', cautionAt: 76, avoidAt: 126 },
    sensitive: { label: 'Asthma / Sensitive', cautionAt: 51, avoidAt: 101 },
    family: { label: 'Children & Elderly', cautionAt: 65, avoidAt: 115 }
  };

  function getHealthAdvisories(reading, profileKey = 'general') {
    const aqi = Number(reading?.usAqi ?? 50);
    const pm25 = Number(reading?.pollutants?.pm25 ?? 12);
    const no2 = Number(reading?.pollutants?.no2 ?? 18);
    const o3 = Number(reading?.pollutants?.o3 ?? 40);
    const bestWin = reading?.bestWindow || 'early morning';
    const prof = PROFILE_OFFSETS[profileKey] || PROFILE_OFFSETS.general;

    // 1. Outdoor Exercise
    let exercise;
    if (aqi < prof.cautionAt) {
      exercise = {
        title: 'Outdoor Exercise',
        badge: 'Go Ahead',
        status: 'good',
        text: `Conditions suit full outdoor training for ${prof.label}. Keep hydrated and monitor sudden traffic plumes.`
      };
    } else if (aqi < prof.avoidAt) {
      exercise = {
        title: 'Outdoor Exercise',
        badge: 'Modify Pace',
        status: 'caution',
        text: `Shorten high-intensity intervals or schedule training around ${bestWin}. Choose parks away from busy roads.`
      };
    } else {
      exercise = {
        title: 'Outdoor Exercise',
        badge: 'Move Indoors',
        status: 'avoid',
        text: `Elevated ${reading?.dominant || 'particulate'} load makes heavy breathing outdoors risky. Switch to indoor workouts.`
      };
    }

    // 2. Commute & Transit
    let commute;
    if (aqi <= 75 && no2 < 35) {
      commute = {
        title: 'Commute & Cycling',
        badge: 'Clear',
        status: 'good',
        text: 'Active commuting (walking or cycling) is safe. Side streets offer the lowest roadside NO₂ exposure.'
      };
    } else if (aqi <= 140) {
      commute = {
        title: 'Commute & Cycling',
        badge: 'Take Care',
        status: 'caution',
        text: no2 >= 35
          ? 'Roadside NO₂ is elevated—prefer greenways or transit with cabin recirculation.'
          : 'Moderate haze; reduce strenuous uphill cycling and avoid idling intersections.'
      };
    } else {
      commute = {
        title: 'Commute & Cycling',
        badge: 'Limit Exposure',
        status: 'avoid',
        text: 'Use closed transit or vehicle recirculation mode; wear a well-fitted respirator if walking outdoors.'
      };
    }

    // 3. Home Ventilation
    let ventilation;
    if (aqi <= 65 && pm25 <= 15) {
      ventilation = {
        title: 'Window Ventilation',
        badge: 'Open Windows',
        status: 'good',
        text: 'Outdoor air is cleaner than typical indoor buildup. Cross-ventilate living spaces for 20–30 minutes.'
      };
    } else if (aqi <= 115) {
      ventilation = {
        title: 'Window Ventilation',
        badge: 'Timed Only',
        status: 'caution',
        text: `Keep windows cracked briefly only during the cleanest window (${bestWin}); avoid rush-hour airing.`
      };
    } else {
      ventilation = {
        title: 'Window Ventilation',
        badge: 'Keep Closed',
        status: 'avoid',
        text: 'Seal windows and run a HEPA air purifier or HVAC recirculation with a MERV-13+ filter.'
      };
    }

    // 4. Mask & Personal Protection
    let protection;
    if (aqi < prof.cautionAt && pm25 < 20) {
      protection = {
        title: 'Mask & Precautions',
        badge: 'Not Needed',
        status: 'good',
        text: o3 >= 90
          ? 'No mask needed for particulates, though afternoon ozone is rising—pace outdoor errands.'
          : 'No respiratory protection needed for standard urban errands.'
      };
    } else if (aqi < prof.avoidAt) {
      protection = {
        title: 'Mask & Precautions',
        badge: 'Optional N95',
        status: 'caution',
        text: 'Consider a KN95/N95 for prolonged roadside stays or if you experience throat/eye irritation.'
      };
    } else {
      protection = {
        title: 'Mask & Precautions',
        badge: 'Wear N95',
        status: 'avoid',
        text: 'Wear a snug N95/FFP2 mask outdoors (surgical/cloth masks do not filter fine PM2.5 particles).'
      };
    }

    return [exercise, commute, ventilation, protection];
  }

  global.AeroPulseHealth = {
    PROFILE_OFFSETS,
    getHealthAdvisories
  };
})(window);
