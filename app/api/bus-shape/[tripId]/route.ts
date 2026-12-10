
import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";

type ShapePoint = {
  latitude: number;
  longitude: number;
  sequence: number;
};

type CachedShape = {
  shapeId: string;
  points: ShapePoint[];
};

let tripsFilePromise: Promise<string> | null = null;
let shapesFilePromise: Promise<string> | null = null;

const shapeCache = new Map<string, CachedShape>();

async function getTripsFile() {
  if (!tripsFilePromise) {
    tripsFilePromise = readFile(
      path.join(process.cwd(), "data", "gtfs", "trips.txt"),
      "utf8"
    );
  }

  return tripsFilePromise;
}

async function getShapesFile() {
  if (!shapesFilePromise) {
    shapesFilePromise = readFile(
      path.join(process.cwd(), "data", "gtfs", "shapes.txt"),
      "utf8"
    );
  }

  return shapesFilePromise;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ tripId: string }> }
) {
  try {
    const { tripId } = await params;

    if (!tripId || tripId.length > 150) {
      return NextResponse.json(
        { success: false, error: "Invalid trip ID." },
        { status: 400 }
      );
    }

    const cached = shapeCache.get(tripId);

    if (cached) {
      return NextResponse.json({
        success: true,
        tripId,
        shapeId: cached.shapeId,
        totalPoints: cached.points.length,
        coordinates: cached.points,
        source: "TGSRTC static GTFS shapes",
      });
    }

    const tripsText = await getTripsFile();
    const tripLines = tripsText.split(/\r?\n/);

    const header = tripLines[0].split(",");
    const tripIdIndex = header.indexOf("trip_id");
    const shapeIdIndex = header.indexOf("shape_id");

    if (tripIdIndex === -1 || shapeIdIndex === -1) {
      throw new Error("Required GTFS trip columns were not found.");
    }

    let shapeId: string | null = null;

    for (let i = 1; i < tripLines.length; i++) {
      const columns = tripLines[i].split(",");

      if (columns[tripIdIndex] === tripId) {
        shapeId = columns[shapeIdIndex];
        break;
      }
    }

    if (!shapeId) {
      return NextResponse.json(
        {
          success: false,
          error: "No matching GTFS route shape was found for this trip.",
        },
        { status: 404 }
      );
    }

    const shapesText = await getShapesFile();
    const shapeLines = shapesText.split(/\r?\n/);

    const shapeHeader = shapeLines[0].split(",");
    const idIndex = shapeHeader.indexOf("shape_id");
    const latIndex = shapeHeader.indexOf("shape_pt_lat");
    const lonIndex = shapeHeader.indexOf("shape_pt_lon");
    const sequenceIndex = shapeHeader.indexOf("shape_pt_sequence");

    if (
      idIndex === -1 ||
      latIndex === -1 ||
      lonIndex === -1 ||
      sequenceIndex === -1
    ) {
      throw new Error("Required GTFS shape columns were not found.");
    }

    const points: ShapePoint[] = [];

    for (let i = 1; i < shapeLines.length; i++) {
      const columns = shapeLines[i].split(",");

      if (columns[idIndex] !== shapeId) continue;

      const latitude = Number(columns[latIndex]);
      const longitude = Number(columns[lonIndex]);
      const sequence = Number(columns[sequenceIndex]);

      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        !Number.isFinite(sequence) ||
        Math.abs(latitude) > 90 ||
        Math.abs(longitude) > 180
      ) {
        continue;
      }

      points.push({ latitude, longitude, sequence });
    }

    points.sort((a, b) => a.sequence - b.sequence);

    if (points.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "The matching shape has no valid coordinates.",
          tripId,
          shapeId,
        },
        { status: 404 }
      );
    }

    shapeCache.set(tripId, { shapeId, points });

    return NextResponse.json({
      success: true,
      tripId,
      shapeId,
      totalPoints: points.length,
      coordinates: points,
      source: "TGSRTC static GTFS shapes",
    });
  } catch (error) {
    console.error("Bus shape API error:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Unable to load route shape.",
      },
      { status: 500 }
    );
  }
}
