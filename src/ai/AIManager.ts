/**
 * AIManager — owns and updates all 10 AI opponent controllers.
 *
 * Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7
 */

import { AIController } from './AIController';
import { AI_DRIVING_PROFILES } from './DrivingProfiles';
import { VehicleController, VehicleDefinition, VehicleState } from '../physics/VehicleController';
import { TrackManager } from '../track/TrackManager';

export class AIManager {
  readonly controllers: AIController[] = [];

  constructor(vehicles: VehicleController[]) {
    vehicles.forEach((vehicle, index) => {
      const profile = AI_DRIVING_PROFILES[index % AI_DRIVING_PROFILES.length];
      this.controllers.push(new AIController(profile, vehicle));
    });
  }

  /** Creates 10 AI controllers from vehicle definitions/clones. */
  static createDefault(baseDefs: VehicleDefinition[]): AIManager {
    const controllers: VehicleController[] = [];
    for (let i = 0; i < AI_DRIVING_PROFILES.length; i++) {
      const def = baseDefs[i % baseDefs.length];
      const vc = new VehicleController({
        ...def,
        id: `ai-${i + 1}`,
        name: AI_DRIVING_PROFILES[i].driverName,
      });
      controllers.push(vc);
    }
    return new AIManager(controllers);
  }

  update(
    dt: number,
    track: TrackManager,
    allVehicles: VehicleState[],
    trackHalfWidth: number = 10,
    locked: boolean = false,
  ): void {
    for (const ai of this.controllers) {
      if (locked) {
        ai.vehicle.update(dt, {
          throttle: 0,
          brake: 0,
          steer: 0,
          handbrake: false,
          nitro: false,
        });
      } else {
        const result = ai.update(dt, track, allVehicles, trackHalfWidth);
        ai.vehicle.update(dt, result.input);
      }
    }
  }

  reset(): void {
    for (const ai of this.controllers) {
      ai.reset();
    }
  }
}
