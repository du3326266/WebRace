/**
 * 10 distinct AI driving profiles spanning speed, braking, aggression, and
 * recovery characteristics.
 *
 * Requirements: 9.1, 9.2
 */

export interface DrivingProfile {
  id: string;
  driverName: string;
  color: number;
  /** Multiplier on vehicle max speed (0.70–1.00). */
  topSpeedFactor: number;
  /** Higher values make the AI brake earlier for corners (0.4–1.0). */
  brakingEagerness: number;
  /** Influences overtake willingness and lateral gap tolerance (0.2–0.9). */
  aggression: number;
  /** Speed factor when re-joining the track after going off-course (0.5–1.0). */
  recoverySpeed: number;
  /** Preferred lateral lane offset (-2.5 to +2.5 m) so cars spread naturally. */
  preferredLane: number;
}

export const AI_DRIVING_PROFILES: readonly DrivingProfile[] = [
  {
    id: 'ai-1',
    driverName: 'A. Rossi',
    color: 0xe63946,
    topSpeedFactor: 0.99,
    brakingEagerness: 0.55,
    aggression: 0.88,
    recoverySpeed: 0.95,
    preferredLane: -1.8,
  },
  {
    id: 'ai-2',
    driverName: 'K. Takahashi',
    color: 0x00b4d8,
    topSpeedFactor: 0.96,
    brakingEagerness: 0.68,
    aggression: 0.72,
    recoverySpeed: 0.90,
    preferredLane: 1.5,
  },
  {
    id: 'ai-3',
    driverName: 'L. Weber',
    color: 0xf4a261,
    topSpeedFactor: 0.94,
    brakingEagerness: 0.62,
    aggression: 0.82,
    recoverySpeed: 0.85,
    preferredLane: -0.6,
  },
  {
    id: 'ai-4',
    driverName: 'M. Silva',
    color: 0x2a9d8f,
    topSpeedFactor: 0.91,
    brakingEagerness: 0.74,
    aggression: 0.60,
    recoverySpeed: 0.88,
    preferredLane: 2.2,
  },
  {
    id: 'ai-5',
    driverName: 'S. Moreau',
    color: 0x9b5de5,
    topSpeedFactor: 0.89,
    brakingEagerness: 0.48,
    aggression: 0.90,
    recoverySpeed: 0.78,
    preferredLane: -2.4,
  },
  {
    id: 'ai-6',
    driverName: 'H. Lindqvist',
    color: 0xfee440,
    topSpeedFactor: 0.86,
    brakingEagerness: 0.80,
    aggression: 0.50,
    recoverySpeed: 0.82,
    preferredLane: 0.8,
  },
  {
    id: 'ai-7',
    driverName: 'D. Patel',
    color: 0xf15bb5,
    topSpeedFactor: 0.84,
    brakingEagerness: 0.72,
    aggression: 0.66,
    recoverySpeed: 0.75,
    preferredLane: -1.2,
  },
  {
    id: 'ai-8',
    driverName: 'N. Novak',
    color: 0x06d6a0,
    topSpeedFactor: 0.81,
    brakingEagerness: 0.85,
    aggression: 0.42,
    recoverySpeed: 0.72,
    preferredLane: 2.5,
  },
  {
    id: 'ai-9',
    driverName: 'T. Brooks',
    color: 0xff6b35,
    topSpeedFactor: 0.77,
    brakingEagerness: 0.90,
    aggression: 0.35,
    recoverySpeed: 0.65,
    preferredLane: -2.0,
  },
  {
    id: 'ai-10',
    driverName: 'E. Sato',
    color: 0xa8dadc,
    topSpeedFactor: 0.73,
    brakingEagerness: 0.96,
    aggression: 0.25,
    recoverySpeed: 0.58,
    preferredLane: 1.0,
  },
] as const;
