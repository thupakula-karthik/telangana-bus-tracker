
"use client";

import { useEffect, useMemo, useState } from "react";

type View =
  | "home"
  | "nearby"
  | "journey"
  | "search"
  | "map"
  | "stops"
  | "status";

type Stop = {
  stop_id: string;
  stop_name: string;
  stop_lat: number;
  stop_lon: number;
  distance_m?: number;
};

type LiveBus = {
  id?: string;
  busNumber?: string;
  category?: string;
  serviceType?: string;
  speed?: number;
  latitude?: number;
  longitude?: number;
  lat?: number;
  lon?: number;
  bearing?: number;

  gpsStatus?: string;
  gpsFreshness?: "Live" | "Delayed" | "Stale" | "Unknown";
  gpsAgeMinutes?: number | null;
  lastUpdated?: string;

  routeNumber?: string;
  routeName?: string;
  origin?: string;
  destination?: string;
  nextStop?: string;
  tripMatched?: boolean;

  // Nearest mapped stop / GPS fallback fields from the API.
  locationLabel?: string | null;
  nearestStopName?: string | null;
  nearestStopDistanceMeters?: number | null;
  locationSource?: string | null;
};

type BusApiResponse = {
  success: boolean;
  total?: number;
  categories?: Record<string, number>;
  buses?: LiveBus[];
  fetchedAt?: string;
  error?: string;
};

const FEATURES: {
  id: View;
  title: string;
  description: string;
  icon: string;
  color: string;
}[] = [
  {
    id: "nearby",
    title: "Nearby Buses",
    description: "Find live buses around your location",
    icon: "location",
    color: "green",
  },
  {
    id: "journey",
    title: "Plan Journey",
    description: "Find buses between two stops",
    icon: "route",
    color: "blue",
  },
  {
    id: "search",
    title: "Search Bus",
    description: "Track a bus using its number",
    icon: "search",
    color: "purple",
  },
  {
    id: "map",
    title: "Live Bus Map",
    description: "Explore bus locations on the map",
    icon: "map",
    color: "orange",
  },
  {
    id: "stops",
    title: "Find Bus Stops",
    description: "Discover stops near your location",
    icon: "pin",
    color: "cyan",
  },
  {
    id: "status",
    title: "Live Status",
    description: "Check GPS and live feed information",
    icon: "activity",
    color: "rose",
  },
];

function Icon({
  name,
  size = 24,
}: {
  name: string;
  size?: number;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  switch (name) {
    case "bus":
      return (
        <svg {...common}>
          <path d="M5 17V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v12" />
          <path d="M5 11h14M7 17h10M7 21v-4m10 4v-4" />
          <path d="M8 7h.01M16 7h.01" />
          <circle cx="8" cy="17" r="1" />
          <circle cx="16" cy="17" r="1" />
        </svg>
      );

    case "location":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2v3m0 14v3M2 12h3m14 0h3" />
          <circle cx="12" cy="12" r="8" />
        </svg>
      );

    case "route":
      return (
        <svg {...common}>
          <circle cx="6" cy="18" r="3" />
          <circle cx="18" cy="6" r="3" />
          <path d="M9 18h2a4 4 0 0 0 4-4v-4a4 4 0 0 1 4-4" />
        </svg>
      );

    case "search":
      return (
        <svg {...common}>
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m16 16 5 5" />
        </svg>
      );

    case "map":
      return (
        <svg {...common}>
          <path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z" />
          <path d="M9 3v15m6-12v15" />
        </svg>
      );

    case "pin":
      return (
        <svg {...common}>
          <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
          <circle cx="12" cy="10" r="2.5" />
        </svg>
      );

    case "activity":
      return (
        <svg {...common}>
          <path d="M3 12h4l3-8 4 16 3-8h4" />
        </svg>
      );

    case "home":
      return (
        <svg {...common}>
          <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1z" />
        </svg>
      );

    case "back":
      return (
        <svg {...common}>
          <path d="m15 18-6-6 6-6M9 12h12" />
        </svg>
      );

    case "arrow":
      return (
        <svg {...common}>
          <path d="M5 12h14m-6-6 6 6-6 6" />
        </svg>
      );

    case "refresh":
      return (
        <svg {...common}>
          <path d="M20 7v5h-5M4 17v-5h5" />
          <path d="M5.5 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.5-3" />
        </svg>
      );

    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
        </svg>
      );
  }
}

function distanceBetween(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
) {
  const rad = (value: number) => (value * Math.PI) / 180;
  const earthRadius = 6371000;

  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) *
      Math.cos(rad(lat2)) *
      Math.sin(dLon / 2) ** 2;

  return (
    earthRadius *
    2 *
    Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  );
}

function formatDistance(distance: number) {
  return distance < 1000
    ? `${Math.round(distance)} m`
    : `${(distance / 1000).toFixed(1)} km`;
}

function formatUpdated(value?: string) {
  if (!value) return "Time unavailable";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Time unavailable";
  }

  return date.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getBusCoordinates(bus: LiveBus) {
  const latitude = bus.latitude ?? bus.lat;
  const longitude = bus.longitude ?? bus.lon;

  if (
    typeof latitude !== "number" ||
    typeof longitude !== "number" ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    return null;
  }

  return { latitude, longitude };
}

function getNearestStopName(bus: LiveBus) {
  const value = bus.nearestStopName || bus.locationLabel;

  if (!value) return null;

  // The API may return labels such as "Near GOLLAPALLY".
  return value.replace(/^near\s+/i, "").trim();
}

function getNearestStopDistance(bus: LiveBus) {
  const value = bus.nearestStopDistanceMeters;

  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

export default function Home() {
  const [view, setView] = useState<View>("home");

  const [buses, setBuses] = useState<LiveBus[]>([]);
  const [totalBuses, setTotalBuses] = useState(0);
  const [categories, setCategories] = useState<Record<string, number>>({});
  const [fetchedAt, setFetchedAt] = useState("");
  const [loadingBuses, setLoadingBuses] = useState(true);
  const [busError, setBusError] = useState("");

  const [location, setLocation] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);

  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");
  const [radius, setRadius] = useState(10);

  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [fromStop, setFromStop] = useState<Stop | null>(null);
  const [toStop, setToStop] = useState<Stop | null>(null);
  const [fromSuggestions, setFromSuggestions] = useState<Stop[]>([]);
  const [toSuggestions, setToSuggestions] = useState<Stop[]>([]);

  const [busNumber, setBusNumber] = useState("");
  const [busSearch, setBusSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All");

  const [nearbyStops, setNearbyStops] = useState<Stop[]>([]);
  const [stopQuery, setStopQuery] = useState("");
  const [stopSuggestions, setStopSuggestions] = useState<Stop[]>([]);

  const [journeyError, setJourneyError] = useState("");

  // Fetch live buses and refresh every 60 seconds.
  useEffect(() => {
    let active = true;

    async function loadBuses() {
      try {
        const response = await fetch("/api/buses", {
          cache: "no-store",
        });

        if (!response.ok) {
          throw new Error("Unable to load live bus information.");
        }

        const data: BusApiResponse = await response.json();

        if (!data.success) {
          throw new Error(data.error || "Live bus data is unavailable.");
        }

        if (!active) return;

        setBuses(Array.isArray(data.buses) ? data.buses : []);
        setTotalBuses(data.total || 0);
        setCategories(data.categories || {});
        setFetchedAt(data.fetchedAt || "");
        setBusError("");
      } catch (error) {
        if (!active) return;

        setBusError(
          error instanceof Error
            ? error.message
            : "Unable to load live buses."
        );
      } finally {
        if (active) setLoadingBuses(false);
      }
    }

    loadBuses();

    const interval = window.setInterval(loadBuses, 60000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  // Calculate the distance between the passenger and every bus.
  const nearbyBuses = useMemo(() => {
    if (!location) return [];

    return buses
      .map((bus) => {
        const coordinates = getBusCoordinates(bus);

        if (!coordinates) return null;

        const distance = distanceBetween(
          location.latitude,
          location.longitude,
          coordinates.latitude,
          coordinates.longitude
        );

        return { ...bus, distance };
      })
      .filter(
        (bus): bus is LiveBus & { distance: number } =>
          bus !== null && bus.distance <= radius * 1000
      )
      .sort((a, b) => a.distance - b.distance);
  }, [buses, location, radius]);

  const filteredBuses = useMemo(() => {
    return buses.filter((bus) => {
      const matchesCategory =
        categoryFilter === "All" || bus.category === categoryFilter;

      const matchesSearch =
        !busSearch.trim() ||
        (bus.busNumber || "")
          .toLowerCase()
          .includes(busSearch.trim().toLowerCase());

      return matchesCategory && matchesSearch;
    });
  }, [buses, categoryFilter, busSearch]);

  const freshnessCounts = useMemo(() => {
    return {
      Live: buses.filter(
        (bus) =>
          bus.gpsFreshness === "Live" ||
          (!bus.gpsFreshness && bus.gpsStatus === "Recent")
      ).length,

      Delayed: buses.filter(
        (bus) => bus.gpsFreshness === "Delayed"
      ).length,

      Stale: buses.filter(
        (bus) =>
          bus.gpsFreshness === "Stale" ||
          (!bus.gpsFreshness &&
            Boolean(bus.gpsStatus) &&
            bus.gpsStatus !== "Recent")
      ).length,

      Unknown: buses.filter(
        (bus) =>
          bus.gpsFreshness === "Unknown" ||
          (!bus.gpsFreshness && !bus.gpsStatus)
      ).length,
    };
  }, [buses]);

  function gpsLabel(bus: LiveBus) {
    const status =
      bus.gpsFreshness ||
      (bus.gpsStatus === "Recent" ? "Live" : "Stale");

    return status.toUpperCase();
  }

  function gpsClass(bus: LiveBus) {
    const status =
      bus.gpsFreshness ||
      (bus.gpsStatus === "Recent" ? "Live" : "Stale");

    if (status === "Live") {
      return "bg-green-100 text-green-700";
    }

    if (status === "Delayed") {
      return "bg-amber-100 text-amber-700";
    }

    if (status === "Stale") {
      return "bg-slate-100 text-slate-600";
    }

    return "bg-gray-100 text-gray-600";
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      setLocationMessage(
        "Your browser does not support location services."
      );
      return;
    }

    setLocating(true);
    setLocationMessage("");

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const coords = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };

        setLocation(coords);

        try {
          const response = await fetch(
            `/api/stops?lat=${coords.latitude}&lon=${coords.longitude}&limit=15`,
            { cache: "no-store" }
          );

          const data = await response.json();

          if (response.ok && data.success) {
            setNearbyStops(data.stops || []);
          }

          setLocationMessage(
            "Your location is ready. Showing buses nearest to you."
          );
        } catch {
          setLocationMessage(
            "Location found. Nearby stop information is temporarily unavailable."
          );
        } finally {
          setLocating(false);
        }
      },
      (error) => {
        setLocating(false);

        if (error.code === error.PERMISSION_DENIED) {
          setLocationMessage(
            "Location permission was denied. Allow location access in your browser settings and try again."
          );
        } else if (error.code === error.POSITION_UNAVAILABLE) {
          setLocationMessage("Your current location is unavailable.");
        } else {
          setLocationMessage(
            "Could not get your location. Please try again."
          );
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 30000,
      }
    );
  }

  async function searchStops(
    query: string,
    field: "from" | "to" | "general"
  ) {
    if (query.trim().length < 2) {
      if (field === "from") setFromSuggestions([]);
      if (field === "to") setToSuggestions([]);
      if (field === "general") setStopSuggestions([]);
      return;
    }

    try {
      const response = await fetch(
        `/api/stops?q=${encodeURIComponent(query.trim())}&limit=12`,
        { cache: "no-store" }
      );

      const data = await response.json();

      if (!response.ok || !data.success) return;

      const results: Stop[] = data.stops || [];

      if (field === "from") setFromSuggestions(results);
      if (field === "to") setToSuggestions(results);
      if (field === "general") setStopSuggestions(results);
    } catch (error) {
      console.error("Stop search error:", error);
    }
  }

  function chooseStop(stop: Stop, field: "from" | "to") {
    if (field === "from") {
      setFrom(stop.stop_name);
      setFromStop(stop);
      setFromSuggestions([]);
    } else {
      setTo(stop.stop_name);
      setToStop(stop);
      setToSuggestions([]);
    }
  }

  function planJourney() {
    setJourneyError("");

    if (!fromStop || !toStop) {
      setJourneyError(
        "Please select both locations from the suggested TGSRTC stops."
      );
      return;
    }

    if (fromStop.stop_id === toStop.stop_id) {
      setJourneyError(
        "Starting point and destination cannot be the same."
      );
      return;
    }

    const params = new URLSearchParams({
      from: `${fromStop.stop_lat},${fromStop.stop_lon}`,
      to: `${toStop.stop_lat},${toStop.stop_lon}`,
    });

    window.location.href = `/routes?${params.toString()}`;
  }

  function trackBus() {
    const number = busNumber.trim().replace(/\s/g, "");

    if (!number) {
      setBusSearch("Please enter a bus number first.");
      return;
    }

    window.location.href = `/bus/${encodeURIComponent(number)}`;
  }

  function openFeature(feature: View) {
    setView(feature);
    window.scrollTo({ top: 0, behavior: "smooth" });

    if ((feature === "nearby" || feature === "stops") && !location) {
      useMyLocation();
    }
  }

  function selectFeature(feature: View) {
    setView(feature);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function Header() {
    return (
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <button
            onClick={() => selectFeature("home")}
            className="flex items-center gap-3 text-left"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-green-700 text-white">
              <Icon name="bus" size={26} />
            </span>

            <span>
              <span className="block text-base font-extrabold text-slate-900 sm:text-lg">
                Telangana Bus Tracker
              </span>
              <span className="block text-xs text-slate-500">
                Your journey, made easier
              </span>
            </span>
          </button>

          <button
            onClick={() => selectFeature("home")}
            className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <span className="flex items-center gap-2">
              <Icon name="home" size={17} />
              <span className="hidden sm:inline">Home</span>
            </span>
          </button>
        </div>
      </header>
    );
  }

  function PageHeading({
    title,
    description,
  }: {
    title: string;
    description: string;
  }) {
    return (
      <div className="mb-7">
        <button
          onClick={() => selectFeature("home")}
          className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-green-700 hover:text-green-800"
        >
          <Icon name="back" size={18} />
          Back to all services
        </button>

        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          {title}
        </h1>

        <p className="mt-2 text-sm leading-6 text-slate-500 sm:text-base">
          {description}
        </p>
      </div>
    );
  }

  // Bus card with actual trip information and nearest-stop fallback.
  function BusCard({
    bus,
    distance,
  }: {
    bus: LiveBus;
    distance?: number;
  }) {
    const number = bus.busNumber || "Bus number unavailable";
    const coordinates = getBusCoordinates(bus);
    const nearestStop = getNearestStopName(bus);
    const nearestStopDistance = getNearestStopDistance(bus);

    const hasTripDetails =
      Boolean(bus.tripMatched) ||
      Boolean(bus.origin) ||
      Boolean(bus.destination);

    const hasNearestStop =
      Boolean(nearestStop) && nearestStopDistance !== null;

    const googleMapsUrl = coordinates
      ? `https://www.google.com/maps?q=${coordinates.latitude},${coordinates.longitude}`
      : null;

    return (
      <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:shadow-md sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Bus number
            </p>

            <h3 className="mt-1 text-xl font-extrabold text-slate-900">
              {number}
            </h3>

            <p className="mt-1 text-sm text-slate-500">
              {bus.routeNumber
                ? `Route ${bus.routeNumber}`
                : bus.category || bus.serviceType || "TGSRTC service"}
            </p>
          </div>

          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${gpsClass(bus)}`}
          >
            {gpsLabel(bus)}
          </span>
        </div>

        {hasTripDetails ? (
          <div className="my-4 rounded-xl bg-slate-50 p-3">
            <div className="flex gap-3">
              <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-green-600" />

              <div className="min-w-0">
                <p className="text-xs text-slate-400">FROM</p>
                <p className="break-words text-sm font-semibold text-slate-800">
                  {bus.origin || "Trip origin unavailable"}
                </p>
              </div>
            </div>

            <div className="my-2 ml-1 h-4 border-l-2 border-dashed border-slate-300" />

            <div className="flex gap-3">
              <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />

              <div className="min-w-0">
                <p className="text-xs text-slate-400">GOING TO</p>
                <p className="break-words text-sm font-semibold text-slate-800">
                  {bus.destination || "Destination unavailable"}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="my-4 rounded-xl border border-blue-100 bg-blue-50 p-3">
            <div className="flex items-center gap-2">
              <Icon name="location" size={18} />
              <p className="text-sm font-bold text-blue-900">
                Live GPS location
              </p>
            </div>

            {hasNearestStop ? (
              <div className="mt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
                  Nearest mapped stop
                </p>

                <p className="mt-1 break-words text-sm font-bold text-slate-900">
                  {nearestStop}
                </p>

                <p className="mt-1 text-sm text-blue-800">
                  {formatDistance(nearestStopDistance!)} from this bus
                </p>

                {nearestStopDistance! > 2000 && (
                  <p className="mt-2 text-xs leading-5 text-blue-700">
                    This is the nearest mapped stop by distance. It may not
                    be on this bus's route.
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-3">
                <p className="text-sm font-semibold text-slate-800">
                  No nearby mapped stop could be identified.
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Use the GPS coordinates below to view the bus location.
                </p>
              </div>
            )}

            {coordinates && (
              <div className="mt-3 border-t border-blue-200 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
                  Bus coordinates
                </p>

                <p className="mt-1 text-sm font-semibold text-slate-800">
                  {coordinates.latitude.toFixed(5)},{" "}
                  {coordinates.longitude.toFixed(5)}
                </p>

                {googleMapsUrl && (
                  <a
                    href={googleMapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-blue-800 underline"
                  >
                    View bus location on Google Maps
                    <Icon name="arrow" size={13} />
                  </a>
                )}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <p className="text-xs text-slate-400">NEXT STOP</p>
            <p className="mt-1 font-semibold text-slate-800">
              {bus.nextStop || "Not available"}
            </p>
          </div>

          <div>
            <p className="text-xs text-slate-400">SPEED</p>
            <p className="mt-1 font-semibold text-slate-800">
              {typeof bus.speed === "number"
                ? `${Math.round(bus.speed)} km/h`
                : "Not available"}
            </p>
          </div>

          {distance !== undefined && (
            <div className="col-span-2 border-t border-slate-100 pt-3">
              <p className="text-xs text-slate-400">
                DISTANCE FROM YOUR LOCATION
              </p>
              <p className="mt-1 font-bold text-green-700">
                {formatDistance(distance)}
              </p>
            </div>
          )}
        </div>

        <a
          href={`/bus/${encodeURIComponent(bus.busNumber || "")}`}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-green-700"
        >
          Track this bus
          <Icon name="arrow" size={17} />
        </a>
      </article>
    );
  }

  const activeFeature = FEATURES.find((item) => item.id === view);

  return (
    <main className="min-h-screen bg-slate-50 pb-24 text-slate-900">
      <Header />

      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-9">
        {/* HOME */}
        {view === "home" && (
          <>
            <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-blue-950 to-green-900 px-5 py-9 text-white shadow-lg sm:px-10 sm:py-12">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-green-300">
                Telangana public transport
              </p>

              <h1 className="mt-4 max-w-2xl text-3xl font-extrabold leading-tight sm:text-5xl">
                Where would you like to go?
              </h1>

              <p className="mt-4 max-w-xl text-sm leading-6 text-slate-200 sm:text-base">
                Find nearby buses, plan your journey and explore live bus
                locations across Telangana.
              </p>

              <button
                onClick={() => openFeature("nearby")}
                className="mt-7 inline-flex min-h-12 items-center gap-3 rounded-xl bg-green-500 px-5 py-3 font-bold text-white shadow-lg transition hover:bg-green-400"
              >
                <Icon name="location" size={21} />
                Find buses near me
                <Icon name="arrow" size={18} />
              </button>

              <div className="mt-8 flex flex-wrap gap-3 text-xs text-slate-200">
                <span className="rounded-full border border-white/20 bg-white/10 px-3 py-2">
                  {loadingBuses
                    ? "Loading live feed..."
                    : `${totalBuses.toLocaleString("en-IN")} vehicle records`}
                </span>

                <span className="rounded-full border border-white/20 bg-white/10 px-3 py-2">
                  Auto refresh: 60 seconds
                </span>
              </div>
            </section>

            <section className="mt-9">
              <div className="mb-5">
                <p className="text-xs font-bold uppercase tracking-widest text-green-700">
                  Explore services
                </p>

                <h2 className="mt-2 text-2xl font-extrabold text-slate-900">
                  What do you need today?
                </h2>

                <p className="mt-2 text-sm text-slate-500">
                  Tap any service to open its full section.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5">
                {FEATURES.map((feature) => (
                  <button
                    key={feature.id}
                    onClick={() => openFeature(feature.id)}
                    className="group min-h-40 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:-translate-y-1 hover:border-green-300 hover:shadow-lg sm:min-h-48 sm:p-6"
                  >
                    <span
                      className={`flex h-12 w-12 items-center justify-center rounded-2xl ${
                        feature.color === "green"
                          ? "bg-green-100 text-green-700"
                          : feature.color === "blue"
                            ? "bg-blue-100 text-blue-700"
                            : feature.color === "purple"
                              ? "bg-purple-100 text-purple-700"
                              : feature.color === "orange"
                                ? "bg-orange-100 text-orange-700"
                                : feature.color === "cyan"
                                  ? "bg-cyan-100 text-cyan-700"
                                  : "bg-rose-100 text-rose-700"
                      }`}
                    >
                      <Icon name={feature.icon} size={27} />
                    </span>

                    <h3 className="mt-4 text-base font-extrabold text-slate-900 sm:text-lg">
                      {feature.title}
                    </h3>

                    <p className="mt-2 text-xs leading-5 text-slate-500 sm:text-sm">
                      {feature.description}
                    </p>

                    <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-green-700">
                      Open
                      <Icon name="arrow" size={14} />
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <section className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Total vehicle records</p>
                <p className="mt-2 text-2xl font-extrabold">
                  {loadingBuses
                    ? "..."
                    : totalBuses.toLocaleString("en-IN")}
                </p>
              </div>

              <div className="rounded-2xl border border-green-200 bg-green-50 p-4">
                <p className="text-xs text-green-700">Live GPS</p>
                <p className="mt-2 text-2xl font-extrabold text-green-800">
                  {freshnessCounts.Live.toLocaleString("en-IN")}
                </p>
              </div>

              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                <p className="text-xs text-amber-700">Delayed GPS</p>
                <p className="mt-2 text-2xl font-extrabold text-amber-800">
                  {freshnessCounts.Delayed.toLocaleString("en-IN")}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Last refresh</p>
                <p className="mt-2 text-lg font-extrabold">
                  {formatUpdated(fetchedAt)}
                </p>
              </div>
            </section>
          </>
        )}

        {/* NEARBY BUSES */}
        {view === "nearby" && (
          <section>
            <PageHeading
              title="Nearby Live Buses"
              description="Find buses closest to your current location. When trip information is unavailable, we show the nearest mapped stop or the bus GPS coordinates."
            />

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-bold">Your current location</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Allow location access to calculate bus distances.
                  </p>
                </div>

                <button
                  onClick={useMyLocation}
                  disabled={locating}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-green-700 px-5 py-3 font-bold text-white hover:bg-green-800 disabled:opacity-60"
                >
                  <Icon name="location" size={19} />
                  {locating ? "Finding location..." : "Use my location"}
                </button>
              </div>

              {locationMessage && (
                <p className="mt-4 rounded-xl bg-blue-50 p-3 text-sm text-blue-800">
                  {locationMessage}
                </p>
              )}

              {location && (
                <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="rounded-lg bg-green-50 px-3 py-2 text-green-800">
                    Location detected
                  </span>

                  <span>
                    {location.latitude.toFixed(4)},{" "}
                    {location.longitude.toFixed(4)}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-extrabold">Search radius</h2>
                <p className="text-sm text-slate-500">
                  Choose how far away to look.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {[1, 5, 10, 25, 50].map((value) => (
                  <button
                    key={value}
                    onClick={() => setRadius(value)}
                    className={`rounded-xl px-4 py-2 text-sm font-bold ${
                      radius === value
                        ? "bg-green-700 text-white"
                        : "border border-slate-200 bg-white text-slate-700"
                    }`}
                  >
                    {value} km
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold">Buses near you</h2>
                <p className="text-xs text-slate-500">
                  Sorted by distance from your location
                </p>
              </div>

              <span className="text-sm font-semibold text-green-700">
                {location ? nearbyBuses.length : "—"} found
              </span>
            </div>

            {!location && (
              <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-green-50 text-green-700">
                  <Icon name="location" size={30} />
                </span>

                <h3 className="mt-4 font-bold">Find buses around you</h3>

                <p className="mx-auto mt-2 max-w-sm text-sm text-slate-500">
                  Tap Use my location. Your browser will ask permission to
                  share your current location.
                </p>
              </div>
            )}

            {location && (
              <div className="mt-5">
                <label className="mb-2 block text-sm font-bold">
                  FILTER BY BUS CATEGORY
                </label>

                <select
                  value={categoryFilter}
                  onChange={(event) =>
                    setCategoryFilter(event.target.value)
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none focus:border-green-600 sm:max-w-xs"
                >
                  <option value="All">All categories</option>
                  {Object.keys(categories).map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {location && loadingBuses && (
              <p className="mt-5 rounded-xl bg-white p-5 text-sm text-slate-500">
                Loading live buses...
              </p>
            )}

            {location &&
              !loadingBuses &&
              nearbyBuses.filter(
                (bus) =>
                  categoryFilter === "All" ||
                  bus.category === categoryFilter
              ).length === 0 && (
                <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-8 text-center">
                  <h3 className="font-bold">
                    No buses found in this radius
                  </h3>
                  <p className="mt-2 text-sm text-slate-500">
                    Try a larger search radius or another bus category.
                  </p>
                </div>
              )}

            {location && nearbyBuses.length > 0 && (
              <div className="mt-5 grid gap-4 md:grid-cols-2">
                {nearbyBuses
                  .filter(
                    (bus) =>
                      categoryFilter === "All" ||
                      bus.category === categoryFilter
                  )
                  .slice(0, 50)
                  .map((bus, index) => (
                    <BusCard
                      key={`${bus.id || bus.busNumber || "bus"}-${index}`}
                      bus={bus}
                      distance={bus.distance}
                    />
                  ))}
              </div>
            )}
          </section>
        )}

        {/* JOURNEY PLANNER */}
        {view === "journey" && (
          <section>
            <PageHeading
              title="Plan Your Journey"
              description="Choose your boarding stop and destination to find available journey options."
            />

            <div className="max-w-3xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
              <div className="relative">
                <label className="mb-2 block text-sm font-bold text-slate-700">
                  FROM — PICKUP STOP
                </label>

                <input
                  value={from}
                  onChange={(event) => {
                    setFrom(event.target.value);
                    setFromStop(null);
                    searchStops(event.target.value, "from");
                  }}
                  placeholder="Search pickup stop"
                  autoComplete="off"
                  className="w-full rounded-xl border border-slate-300 px-4 py-4 outline-none focus:border-green-600"
                />

                {fromSuggestions.length > 0 && (
                  <div className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                    {fromSuggestions.map((stop) => (
                      <button
                        key={stop.stop_id}
                        onClick={() => chooseStop(stop, "from")}
                        className="block w-full border-b border-slate-100 px-4 py-3 text-left hover:bg-green-50"
                      >
                        <span className="block font-semibold">
                          {stop.stop_name}
                        </span>
                        <span className="text-xs text-slate-500">
                          Verified TGSRTC stop
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {fromStop && (
                  <p className="mt-2 text-xs font-semibold text-green-700">
                    Pickup stop selected
                  </p>
                )}
              </div>

              <div className="my-5 flex justify-center">
                <span className="rounded-full bg-slate-100 p-3 text-slate-600">
                  <Icon name="route" size={22} />
                </span>
              </div>

              <div className="relative">
                <label className="mb-2 block text-sm font-bold text-slate-700">
                  TO — DESTINATION
                </label>

                <input
                  value={to}
                  onChange={(event) => {
                    setTo(event.target.value);
                    setToStop(null);
                    searchStops(event.target.value, "to");
                  }}
                  placeholder="Search destination stop"
                  autoComplete="off"
                  className="w-full rounded-xl border border-slate-300 px-4 py-4 outline-none focus:border-green-600"
                />

                {toSuggestions.length > 0 && (
                  <div className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                    {toSuggestions.map((stop) => (
                      <button
                        key={stop.stop_id}
                        onClick={() => chooseStop(stop, "to")}
                        className="block w-full border-b border-slate-100 px-4 py-3 text-left hover:bg-green-50"
                      >
                        <span className="block font-semibold">
                          {stop.stop_name}
                        </span>
                        <span className="text-xs text-slate-500">
                          Verified TGSRTC stop
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {toStop && (
                  <p className="mt-2 text-xs font-semibold text-green-700">
                    Destination selected
                  </p>
                )}
              </div>

              {journeyError && (
                <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
                  {journeyError}
                </p>
              )}

              <button
                onClick={planJourney}
                className="mt-6 flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-green-700 px-5 py-4 font-bold text-white hover:bg-green-800"
              >
                <Icon name="search" size={19} />
                Find available journeys
              </button>

              <p className="mt-3 text-xs text-slate-400">
                Journey results use the existing TGSRTC timetable planner.
                Timetable availability does not guarantee a live bus.
              </p>
            </div>
          </section>
        )}

        {/* BUS SEARCH */}
        {view === "search" && (
          <section>
            <PageHeading
              title="Search a Bus"
              description="Enter the vehicle registration number to open its tracking details."
            />

            <div className="max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-purple-100 text-purple-700">
                <Icon name="bus" size={30} />
              </span>

              <label className="mb-2 mt-6 block text-sm font-bold">
                BUS REGISTRATION NUMBER
              </label>

              <input
                value={busNumber}
                onChange={(event) => {
                  setBusNumber(event.target.value.toUpperCase());
                  setBusSearch("");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    trackBus();
                  }
                }}
                placeholder="Example: TS08Z0247"
                className="w-full rounded-xl border border-slate-300 px-4 py-4 text-lg uppercase outline-none focus:border-green-600"
              />

              {busSearch && (
                <p className="mt-2 text-sm text-red-600">{busSearch}</p>
              )}

              <button
                onClick={trackBus}
                className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-green-700 px-5 py-4 font-bold text-white hover:bg-green-800"
              >
                <Icon name="search" size={19} />
                Track this bus
              </button>
            </div>

            <div className="mt-7">
              <h2 className="mb-4 text-lg font-extrabold">
                Recently available buses
              </h2>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {buses.slice(0, 6).map((bus, index) => (
                  <button
                    key={`${bus.id || bus.busNumber || "bus"}-${index}`}
                    onClick={() => {
                      setBusNumber(bus.busNumber || "");
                      setBusSearch("");
                    }}
                    className="rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-green-400"
                  >
                    <span className="font-extrabold">
                      {bus.busNumber || "Unknown bus"}
                    </span>
                    <span className="mt-1 block text-xs text-slate-500">
                      {bus.routeNumber || bus.category || "TGSRTC"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* LIVE MAP */}
        {view === "map" && (
          <section>
            <PageHeading
              title="Live Bus Map"
              description="Explore the existing interactive map in a full-size view."
            />

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <iframe
                src="/map"
                title="Telangana live bus map"
                className="h-[72vh] min-h-[520px] w-full"
              />
            </div>

            <p className="mt-3 text-xs text-slate-500">
              Map details depend on the existing map page and available GPS
              vehicle records.
            </p>
          </section>
        )}

        {/* BUS STOPS */}
        {view === "stops" && (
          <section>
            <PageHeading
              title="Find Bus Stops"
              description="Find nearby TGSRTC stops or search for a particular bus stop."
            />

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <button
                onClick={useMyLocation}
                disabled={locating}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-green-700 px-5 py-3 font-bold text-white hover:bg-green-800 disabled:opacity-60 sm:w-auto"
              >
                <Icon name="location" size={19} />
                {locating ? "Finding nearby stops..." : "Find stops near me"}
              </button>

              {locationMessage && (
                <p className="mt-3 text-sm text-slate-600">
                  {locationMessage}
                </p>
              )}

              <div className="mt-6">
                <label className="mb-2 block text-sm font-bold">
                  SEARCH BUS STOP
                </label>

                <input
                  value={stopQuery}
                  onChange={(event) => {
                    setStopQuery(event.target.value);
                    searchStops(event.target.value, "general");
                  }}
                  placeholder="Enter stop name"
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-600"
                />

                {stopSuggestions.length > 0 && (
                  <div className="mt-2 overflow-hidden rounded-xl border border-slate-200">
                    {stopSuggestions.map((stop) => (
                      <div
                        key={stop.stop_id}
                        className="border-b border-slate-100 p-4 last:border-0"
                      >
                        <p className="font-semibold">{stop.stop_name}</p>

                        <p className="mt-1 text-xs text-slate-500">
                          Stop ID: {stop.stop_id}
                        </p>

                        <a
                          className="mt-2 inline-block text-sm font-semibold text-green-700"
                          target="_blank"
                          rel="noreferrer"
                          href={`https://www.google.com/maps?q=${stop.stop_lat},${stop.stop_lon}`}
                        >
                          View on map
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-7">
              <h2 className="mb-4 text-lg font-extrabold">
                Nearby stops
              </h2>

              {nearbyStops.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-7 text-center text-sm text-slate-500">
                  Share your location to discover nearby bus stops.
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {nearbyStops.map((stop) => (
                    <div
                      key={stop.stop_id}
                      className="rounded-xl border border-slate-200 bg-white p-4"
                    >
                      <p className="font-bold">{stop.stop_name}</p>

                      <p className="mt-1 text-xs text-slate-500">
                        {typeof stop.distance_m === "number"
                          ? formatDistance(stop.distance_m)
                          : "Distance unavailable"}
                      </p>

                      <a
                        className="mt-3 inline-block text-sm font-semibold text-green-700"
                        target="_blank"
                        rel="noreferrer"
                        href={`https://www.google.com/maps?q=${stop.stop_lat},${stop.stop_lon}`}
                      >
                        View directions
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* LIVE STATUS */}
        {view === "status" && (
          <section>
            <PageHeading
              title="Live Feed Status"
              description="Understand the available vehicle records and the age of their GPS updates."
            />

            {busError && (
              <div className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                {busError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                {
                  label: "Live GPS",
                  count: freshnessCounts.Live,
                  note: "Updated within 5 minutes",
                  style: "bg-green-50 border-green-200 text-green-800",
                },
                {
                  label: "Delayed GPS",
                  count: freshnessCounts.Delayed,
                  note: "5 to 30 minutes old",
                  style: "bg-amber-50 border-amber-200 text-amber-800",
                },
                {
                  label: "Stale GPS",
                  count: freshnessCounts.Stale,
                  note: "Older than 30 minutes",
                  style: "bg-slate-100 border-slate-200 text-slate-800",
                },
                {
                  label: "Unknown GPS",
                  count: freshnessCounts.Unknown,
                  note: "Timestamp unavailable",
                  style: "bg-gray-50 border-gray-200 text-gray-800",
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className={`rounded-2xl border p-4 ${item.style}`}
                >
                  <p className="text-sm font-bold">{item.label}</p>
                  <p className="mt-3 text-3xl font-extrabold">
                    {item.count.toLocaleString("en-IN")}
                  </p>
                  <p className="mt-2 text-xs">{item.note}</p>
                </div>
              ))}
            </div>

            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="font-extrabold">Feed information</h2>

              <div className="mt-4 divide-y divide-slate-100">
                <div className="flex justify-between gap-4 py-3 text-sm">
                  <span className="text-slate-500">API status</span>
                  <span className="font-bold">
                    {loadingBuses
                      ? "Loading"
                      : busError
                        ? "Unavailable"
                        : "Connected"}
                  </span>
                </div>

                <div className="flex justify-between gap-4 py-3 text-sm">
                  <span className="text-slate-500">Vehicle records</span>
                  <span className="font-bold">
                    {totalBuses.toLocaleString("en-IN")}
                  </span>
                </div>

                <div className="flex justify-between gap-4 py-3 text-sm">
                  <span className="text-slate-500">Last fetched</span>
                  <span className="font-bold">
                    {formatUpdated(fetchedAt)}
                  </span>
                </div>

                <div className="flex justify-between gap-4 py-3 text-sm">
                  <span className="text-slate-500">Refresh interval</span>
                  <span className="font-bold">60 seconds</span>
                </div>
              </div>
            </div>

            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="font-extrabold">Vehicle categories</h2>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {Object.entries(categories).map(([name, count]) => (
                  <div
                    key={name}
                    className="rounded-xl bg-slate-50 p-3"
                  >
                    <p className="text-xs text-slate-500">{name}</p>
                    <p className="mt-1 text-xl font-extrabold">
                      {count.toLocaleString("en-IN")}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <button
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 font-bold text-white hover:bg-green-700"
            >
              <Icon name="refresh" size={18} />
              Refresh page
            </button>
          </section>
        )}
      </div>

      {activeFeature && (
        <div className="mx-auto max-w-7xl px-4 pb-5 text-center sm:px-6">
          <p className="text-xs text-slate-400">
            {activeFeature.title} · Telangana Bus Tracker
          </p>
        </div>
      )}

      <footer className="border-t border-slate-200 bg-white px-4 py-6 text-center">
        <p className="font-bold text-slate-800">
          Telangana Bus Tracker
        </p>

        <p className="mt-1 text-xs text-slate-500">
          An independent passenger information project. Not affiliated with
          TGSRTC.
        </p>
      </footer>

      <nav className="fixed bottom-0 left-0 right-0 z-50 border-t border-slate-200 bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] pt-2 backdrop-blur">
        <div className="mx-auto grid max-w-xl grid-cols-4 gap-1">
          {[
            { id: "home" as View, label: "Home", icon: "home" },
            { id: "nearby" as View, label: "Nearby", icon: "location" },
            { id: "map" as View, label: "Map", icon: "map" },
            { id: "status" as View, label: "Status", icon: "activity" },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => openFeature(item.id)}
              className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-xs font-semibold transition ${
                view === item.id
                  ? "bg-green-50 text-green-800"
                  : "text-slate-500 hover:bg-slate-50"
              }`}
            >
              <Icon name={item.icon} size={21} />
              {item.label}
            </button>
          ))}
        </div>
      </nav>
    </main>
  );
}
