import { connection, NextRequest, NextResponse } from "next/server";
import { readFile } from "fs/promises";
import path from "path";


type Stop = {
  stop_id: string;
  stop_name: string;
  stop_lat: number;
  stop_lon: number;
};

let stopsCache: Promise<Stop[]> | null = null;

// CSV parser that supports quoted commas and quoted multiline fields.
function parseCsv(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let insideQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const char = content[i];

    if (char === '"') {
      if (insideQuotes && content[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (char === "," && !insideQuotes) {
      row.push(field);
      field = "";
    } else if ((char === "\n" || char === "\r") && !insideQuotes) {
      if (char === "\r" && content[i + 1] === "\n") {
        i++;
      }

      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

async function loadStops(): Promise<Stop[]> {
  if (!stopsCache) {
    stopsCache = (async () => {
      const filePath = path.join(
        process.cwd(),
        "data",
        "gtfs",
        "stops.txt"
      );

      const content = (
        await readFile(filePath, "utf8")
      ).replace(/^\uFEFF/, "");

      const rows = parseCsv(content);

      if (rows.length < 2) {
        throw new Error("GTFS stops file is empty.");
      }

      const headers = rows[0].map((value) =>
        value.trim().toLowerCase()
      );

      const idIndex = headers.indexOf("stop_id");
      const nameIndex = headers.indexOf("stop_name");
      const latIndex = headers.indexOf("stop_lat");
      const lonIndex = headers.indexOf("stop_lon");

      if (
        idIndex < 0 ||
        nameIndex < 0 ||
        latIndex < 0 ||
        lonIndex < 0
      ) {
        throw new Error("Required GTFS stop columns are missing.");
      }

      const stops: Stop[] = [];

      for (const row of rows.slice(1)) {
        const stopId = row[idIndex]?.trim();
        const stopName = row[nameIndex]?.trim();
        const lat = Number(row[latIndex]);
        const lon = Number(row[lonIndex]);

        if (
          !stopId ||
          !stopName ||
          !Number.isFinite(lat) ||
          !Number.isFinite(lon) ||
          lat < -90 ||
          lat > 90 ||
          lon < -180 ||
          lon > 180
        ) {
          continue;
        }

        stops.push({
          stop_id: stopId,
          stop_name: stopName,
          stop_lat: lat,
          stop_lon: lon,
        });
      }

      return stops;
    })();
  }

  return stopsCache;
}

function distanceInMetres(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRadians = (degrees: number) =>
    (degrees * Math.PI) / 180;

  const earthRadius = 6371000;

  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) ** 2;

  return (
    2 *
    earthRadius *
    Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  );
}

export async function GET(request: NextRequest) {
	await connection();
  try {
    const params = request.nextUrl.searchParams;

    const query = (params.get("q") || "").trim();
    const latValue = params.get("lat");
    const lonValue = params.get("lon");

    const hasCoordinates =
      latValue !== null && lonValue !== null;

    if (!query && !hasCoordinates) {
      return NextResponse.json(
        {
          success: false,
          error: "Enter a stop name or provide coordinates.",
        },
        { status: 400 }
      );
    }

    if (query && query.length < 2) {
      return NextResponse.json(
        {
          success: false,
          error: "Please enter at least two characters.",
        },
        { status: 400 }
      );
    }

    let latitude: number | null = null;
    let longitude: number | null = null;

    if (hasCoordinates) {
      latitude = Number(latValue);
      longitude = Number(lonValue);

      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        return NextResponse.json(
          {
            success: false,
            error: "Invalid latitude or longitude.",
          },
          { status: 400 }
        );
      }
    }

    const stops = await loadStops();

    const requestedLimit = Number(params.get("limit") || 15);
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(Math.max(Math.floor(requestedLimit), 1), 30)
      : 15;

    if (query) {
      const normalizedQuery = query.toLowerCase();

      const matches = stops
        .filter((stop) =>
          stop.stop_name.toLowerCase().includes(normalizedQuery)
        )
        .sort((a, b) => {
          const aName = a.stop_name.toLowerCase();
          const bName = b.stop_name.toLowerCase();

          const aRank =
            aName === normalizedQuery
              ? 0
              : aName.startsWith(normalizedQuery)
                ? 1
                : 2;

          const bRank =
            bName === normalizedQuery
              ? 0
              : bName.startsWith(normalizedQuery)
                ? 1
                : 2;

          return (
            aRank - bRank ||
            a.stop_name.length - b.stop_name.length
          );
        })
        .slice(0, limit);

      return NextResponse.json({
        success: true,
        mode: "search",
        count: matches.length,
        stops: matches,
      });
    }

    const nearbyStops = stops
      .map((stop) => ({
        ...stop,
        distance_m: Math.round(
          distanceInMetres(
            latitude!,
            longitude!,
            stop.stop_lat,
            stop.stop_lon
          )
        ),
      }))
      .sort((a, b) => a.distance_m - b.distance_m)
      .slice(0, limit);

    return NextResponse.json({
      success: true,
      mode: "nearby",
      count: nearbyStops.length,
      stops: nearbyStops,
    });
  } catch (error) {
    console.error("Stop search API error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Unable to load TGSRTC stops.",
      },
      { status: 500 }
    );
  }
}
