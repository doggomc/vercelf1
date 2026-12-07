/* Where a circuit is, for the weather panel of a season the site holds a calendar file for.
   Those calendars carry no coordinates; a past season read from Jolpica brings its own, and they
   are used as given. The key is the circuit name with accents, case and punctuation removed, so
   a circuit that moves to another round between seasons keeps its weather.
   tests/grand-prix-pages.test.ts fails when a round of a season the site holds has no entry. */

import type { RaceEvent } from './schedule';

const key = (name: string): string => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export const CIRCUIT_COORDS: Readonly<Record<string, readonly [number, number]>> = {
  albertparkgrandprixcircuit: [-37.8497, 144.968],
  shanghaiinternationalcircuit: [31.3389, 121.2197],
  suzukacircuit: [34.8431, 136.541],
  miamiinternationalautodrome: [25.9581, -80.2389],
  circuitgillesvilleneuve: [45.5, -73.5228],
  circuitdemonaco: [43.7347, 7.4206],
  circuitdebarcelonacatalunya: [41.57, 2.2611],
  redbullring: [47.2197, 14.7647],
  silverstonecircuit: [52.0786, -1.0169],
  circuitdespafrancorchamps: [50.4372, 5.9714],
  hungaroring: [47.5789, 19.2486],
  circuitparkzandvoort: [52.3888, 4.5409],
  autodromonazionaledimonza: [45.6156, 9.2811],
  madring: [40.4638, -3.6163],
  bakucitycircuit: [40.3725, 49.8533],
  sepanginternationalcircuit: [2.7608, 101.738],
  marinabaystreetcircuit: [1.2914, 103.864],
  circuitoftheamericas: [30.1328, -97.6411],
  autodromohermanosrodriguez: [19.4042, -99.0907],
  autodromojosecarlospace: [-23.7036, -46.6997],
  lasvegasstripstreetcircuit: [36.1147, -115.1728],
  losailinternationalcircuit: [25.49, 51.454],
  lusailinternationalcircuit: [25.49, 51.454],
  yasmarinacircuit: [24.4672, 54.6031],
  bahraininternationalcircuit: [26.0325, 50.5106],
  jeddahcornichecircuit: [21.6319, 39.1044],
  autodromointernacionaldoalgarve: [37.227, -8.6267],
  istanbulpark: [40.9517, 29.405],
};

/** Latitude and longitude of the circuit of a round, or undefined when the site knows none. */
export function circuitCoords(event: Pick<RaceEvent, 'circuit' | 'lat' | 'long'>): readonly [number, number] | undefined {
  if (Number.isFinite(event.lat) && Number.isFinite(event.long)) return [event.lat as number, event.long as number];
  return CIRCUIT_COORDS[key(event.circuit)];
}
