/* Drop-off data for the recycling map. */

/*
  Real electronics drop-off points, checked Dec 5, 2026 against:
  - Recycle My Electronics Ontario authorized drop-off finder (recyclemyelectronics.ca/on/drop-off-locations)
  - Halton Region Waste Management Site page and the Halton community directory (halton.cioc.ca records OAK1346, OAK3758)
  Coordinates come from OpenStreetMap's address search. Hours change: the UI tells people to confirm before going.
*/

export type DropKind = "municipal" | "retail" | "donate";

export interface Dropoff {
  id: string;
  name: string;
  kind: DropKind;
  address: string;
  town: "Oakville" | "Burlington" | "Milton";
  lat: number;
  lng: number;
  hours: string;
  accepts: string;
  note?: string;
  phone?: string;
  source: string;
  sourceName: string;
}

const RME = "https://recyclemyelectronics.ca/on/drop-off-locations";
const RME_ACCEPTS = "Electronics on the Recycle My Electronics accepted list: phones, computers, small electronics and more.";

export const DROPOFFS: Dropoff[] = [
  {
    id: "halton-wms", name: "Halton Waste Management Site", kind: "municipal", town: "Milton",
    address: "5400 Regional Rd 25, Milton, ON L9E 0L2", lat: 43.475, lng: -79.81869,
    hours: "Mon–Sat 8 am–4:30 pm · Sun 8 am–noon (May and June only)",
    accepts: "Electronics recycling, household batteries and hazardous waste. The Reuse Depot here also takes working TVs, stereos and computers.",
    note: "Wipe your data first: the Region isn't responsible for personal information left on devices. Check fees on halton.ca.",
    phone: "311 or 905-825-6000",
    source: "https://www.halton.ca/for-residents/recycling-waste/halton-waste-management-site", sourceName: "Halton Region",
  },
  {
    id: "salvation-army", name: "Salvation Army Thrift Store, Donor Welcome Centre", kind: "donate", town: "Oakville",
    address: "2360 South Service Rd W, Oakville, ON L6L 5M9", lat: 43.41459, lng: -79.73491,
    hours: "Mon–Fri 6:30 am–6 pm · Sat 8 am–4:30 pm · Sun 9 am–5:30 pm",
    accepts: "Donations of computers and electronics, sorted for reuse or recycling.",
    phone: "905-825-9208",
    source: "https://halton.cioc.ca/record/OAK3758", sourceName: "Halton community directory",
  },
  {
    id: "staples-oakville", name: "Staples Oakville", kind: "retail", town: "Oakville",
    address: "320 North Service Rd W, Oakville, ON L6M 2R7", lat: 43.44515, lng: -79.70389,
    hours: "Mon–Fri 8 am–9 pm · Sat 9 am–6 pm · Sun 11 am–5 pm", accepts: RME_ACCEPTS, phone: "905-338-6535",
    source: RME, sourceName: "Recycle My Electronics",
  },
  {
    id: "electrobac-oakville-place", name: "Electrobac bin, Oakville Place", kind: "retail", town: "Oakville",
    address: "240 Leighland Ave, Oakville, ON L6H 3H6", lat: 43.46158, lng: -79.68671,
    hours: "Mall hours", accepts: "Small electronics only: phones, chargers, cables and similar.",
    source: RME, sourceName: "Recycle My Electronics",
  },
  {
    id: "bestbuy-winston", name: "Best Buy Oakville (store 930)", kind: "retail", town: "Oakville",
    address: "2500 Winston Park Dr, Unit A, Oakville, ON L6H 7E5", lat: 43.51695, lng: -79.68462,
    hours: "Mon–Sat 10 am–9 pm · Sun 11 am–6 pm", accepts: RME_ACCEPTS, phone: "905-829-2034",
    source: RME, sourceName: "Recycle My Electronics",
  },
  {
    id: "staples-winston", name: "Staples Winston Churchill", kind: "retail", town: "Oakville",
    address: "2460 Winston Churchill Blvd, Oakville, ON L6H 6J5", lat: 43.52116, lng: -79.68246,
    hours: "Mon–Fri 8 am–9 pm · Sat 9 am–6 pm · Sun 11 am–5 pm", accepts: RME_ACCEPTS, phone: "905-829-1960",
    source: RME, sourceName: "Recycle My Electronics",
  },
  {
    id: "staples-burl-davidson", name: "Staples Burlington (Davidson Ct)", kind: "retail", town: "Burlington",
    address: "3060 Davidson Ct, Unit C2, Burlington, ON L7M 4X7", lat: 43.35774, lng: -79.80647,
    hours: "Mon–Fri 8 am–9 pm · Sat 9 am–6 pm · Sun 11 am–5 pm", accepts: RME_ACCEPTS, phone: "905-332-1071",
    source: RME, sourceName: "Recycle My Electronics",
  },
  {
    id: "electrobac-burl-centre", name: "Electrobac bin, Burlington Centre", kind: "retail", town: "Burlington",
    address: "777 Guelph Line, Burlington, ON L7R 3N2", lat: 43.34936, lng: -79.79194,
    hours: "Mall hours", accepts: "Small electronics only.", note: "The bin is right outside GameStop.",
    source: RME, sourceName: "Recycle My Electronics",
  },
  {
    id: "burlington-camera", name: "Burlington Camera", kind: "retail", town: "Burlington",
    address: "489 Guelph Line, Burlington, ON L7R 3M2", lat: 43.33987, lng: -79.78662,
    hours: "Tue–Fri 9 am–5 pm · Sat 10 am–4 pm · closed Sun and Mon", accepts: RME_ACCEPTS, phone: "905-632-7722",
    source: RME, sourceName: "Recycle My Electronics",
  },
  {
    id: "bestbuy-brant", name: "Best Buy Burlington (store 942)", kind: "retail", town: "Burlington",
    address: "1200 Brant St, Unit 1, Burlington, ON L7P 5C6", lat: 43.34273, lng: -79.82489,
    hours: "Mon–Sat 10 am–9 pm · Sun 11 am–6 pm", accepts: RME_ACCEPTS, phone: "905-332-4758",
    source: RME, sourceName: "Recycle My Electronics",
  },
  {
    id: "bestbuy-milton", name: "Best Buy Milton (store 990)", kind: "retail", town: "Milton",
    address: "1195 Maple Ave, Milton, ON L9T 0A5", lat: 43.53746, lng: -79.87075,
    hours: "Mon–Sat 10 am–9 pm · Sun 11 am–6 pm", accepts: RME_ACCEPTS, phone: "905-693-8601",
    source: RME, sourceName: "Recycle My Electronics",
  },
  {
    id: "staples-milton", name: "Staples Milton", kind: "retail", town: "Milton",
    address: "1220 Steeles Ave E, Unit G6, Milton, ON L9T 6R1", lat: 43.54068, lng: -79.86853,
    hours: "Mon–Fri 8 am–9 pm · Sat 9 am–6 pm · Sun 11 am–5 pm", accepts: RME_ACCEPTS, phone: "905-878-2434",
    source: RME, sourceName: "Recycle My Electronics",
  },
];

export const DROP_KIND: Record<DropKind, { label: string; color: string }> = {
  municipal: { label: "Municipal depot", color: "#f0743e" },
  retail: { label: "Store drop-off", color: "#ececec" },
  donate: { label: "Donate for reuse", color: "#4ade80" },
};

export const CHECKED_ON = "Dec 5, 2026";

