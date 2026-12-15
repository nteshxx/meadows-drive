import type { SignSpec } from '../../shared/signageBuilder';

/** Directional highway & regional junction signboards across the road network. */
export const HIGHWAY_SIGN_SPECS: readonly SignSpec[] = [
  // Sunny Meadows -> East Highway approach
  {
    x: 78,
    z: 7.4,
    yaw: -Math.PI / 2,
    style: 'regional',
    header: 'Sunny Meadows Exit',
    lines: [
      { text: 'Grand Highway (4-Lane)', arrow: 'up' },
      { text: 'Lakeside Village', arrow: 'up' },
    ],
  },
  // Sunny Meadows -> West Highway approach
  {
    x: -78,
    z: -7.4,
    yaw: Math.PI / 2,
    style: 'regional',
    header: 'Sunny Meadows Exit',
    lines: [
      { text: 'Grand Highway (4-Lane)', arrow: 'up' },
      { text: 'Frost Peak (Snow)', arrow: 'up' },
    ],
  },
  // East Interchange: entering highway from Meadows
  {
    x: 129,
    z: 7.4,
    yaw: -Math.PI / 2,
    style: 'highway',
    header: 'Grand Highway · East',
    lines: [
      { text: 'Pine Forest & Mountains', arrow: 'left' },
      { text: 'Lakeside Village', arrow: 'up' },
      { text: 'Coastal Loop & Beach', arrow: 'right' },
    ],
  },
  // East Interchange: southbound highway travelers
  {
    x: 154,
    z: -16,
    yaw: Math.PI,
    style: 'highway',
    header: 'East Interchange',
    lines: [
      { text: 'Lakeside Village', arrow: 'left' },
      { text: 'Sunny Meadows', arrow: 'right' },
      { text: 'Coastal Loop', arrow: 'up' },
    ],
  },
  // East Interchange: northbound highway travelers
  {
    x: 154,
    z: 16,
    yaw: 0,
    style: 'highway',
    header: 'East Interchange',
    lines: [
      { text: 'Pine Forest & Mountains', arrow: 'up' },
      { text: 'Lakeside Village', arrow: 'right' },
      { text: 'Sunny Meadows', arrow: 'left' },
    ],
  },
  // West Interchange: entering highway from Meadows
  {
    x: -129,
    z: -7.4,
    yaw: Math.PI / 2,
    style: 'highway',
    header: 'Grand Highway · West',
    lines: [
      { text: 'Pine Forest & Mountains', arrow: 'right' },
      { text: 'Frost Peak (Snow)', arrow: 'up' },
      { text: 'Coastal Loop & Beach', arrow: 'left' },
    ],
  },
  // West Interchange: northbound highway travelers
  {
    x: -154,
    z: 16,
    yaw: 0,
    style: 'highway',
    header: 'West Interchange',
    lines: [
      { text: 'Pine Forest & Mountains', arrow: 'up' },
      { text: 'Frost Peak (Snow)', arrow: 'left' },
      { text: 'Sunny Meadows', arrow: 'right' },
    ],
  },
  // West Interchange: southbound highway travelers
  {
    x: -154,
    z: -16,
    yaw: Math.PI,
    style: 'highway',
    header: 'West Interchange',
    lines: [
      { text: 'Coastal Loop & Beach', arrow: 'up' },
      { text: 'Frost Peak (Snow)', arrow: 'right' },
      { text: 'Sunny Meadows', arrow: 'left' },
    ],
  },
  // North-East Mountain Switchbacks & Tunnel exit
  {
    x: 68,
    z: -146,
    yaw: 0,
    style: 'highway',
    header: 'North Exit · Mountains',
    lines: [
      { text: 'Mountain Switchbacks', arrow: 'up' },
      { text: 'Hill Tunnel & Overlook', arrow: 'up' },
    ],
  },
  // Highway approach to North-East Mountain exit (eastbound)
  {
    x: 34,
    z: -151,
    yaw: -Math.PI / 2,
    style: 'highway',
    header: 'Alpine Exit Ahead',
    lines: [
      { text: 'Mountain Switchbacks', arrow: 'up-left' },
      { text: 'Lakeside Village', arrow: 'right' },
    ],
  },
  // North-West Pine Forest exit
  {
    x: -68,
    z: -146,
    yaw: 0,
    style: 'highway',
    header: 'North Exit · Forest',
    lines: [
      { text: 'Pine Forest Trails', arrow: 'up' },
      { text: 'Frost Peak (Snow)', arrow: 'left' },
    ],
  },
  // South Coastal Loop exit
  {
    x: 68,
    z: 146,
    yaw: Math.PI,
    style: 'highway',
    header: 'South Exit · Coast',
    lines: [
      { text: 'Coastal Loop & Beach', arrow: 'up' },
      { text: 'Lighthouse Headland', arrow: 'up' },
    ],
  },
  // Highway approach to South Coast exit (eastbound)
  {
    x: 32,
    z: 153,
    yaw: -Math.PI / 2,
    style: 'highway',
    header: 'Coast Exit Ahead',
    lines: [
      { text: 'Sandy Beach & Lighthouse', arrow: 'right' },
      { text: 'Lakeside Village', arrow: 'up' },
    ],
  },
];
