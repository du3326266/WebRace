# Requirements Document

## Introduction

This document defines the requirements for **3D Racing Championship**, a fully browser-based, single-player 3D car racing game targeting desktop web browsers. The game requires no login, registration, or backend services. It delivers an arcade-simulation hybrid racing experience with realistic vehicle physics, AI opponents, five distinct racing environments, advanced WebGL2 rendering, and a polished user interface. The project is built with Three.js and JavaScript/TypeScript, targeting stable 60 FPS gameplay on typical desktop hardware.

## Glossary

| Term | Definition |
|------|------------|
| **Game** | The 3D Racing Championship browser application. |
| **Player** | The human user controlling a single vehicle. |
| **Vehicle** | A 3D-modelled car that can be driven or controlled by AI. |
| **AI Opponent** | A bot-controlled vehicle that races independently using waypoints and decision logic. |
| **Map** | A complete, closed racing environment with a defined track, boundaries, and scenery. |
| **Track** | The driveable road surface within a Map, including start/finish line, checkpoints, and lap geometry. |
| **Checkpoint** | A gate on the Track that must be passed in order to validate lap progress. |
| **Lap** | One complete traversal of the Track, validated by passing all Checkpoints and crossing the Finish Line. |
| **Finish Line** | The boundary on the Track that, when crossed after completing all Checkpoints, records a completed Lap. |
| **Race** | A competitive event on a single Map in which the Player and 10 AI Opponents complete a fixed number of Laps. |
| **HUD** | Heads-Up Display — the in-race overlay showing speed, position, lap, timer, minimap, and nitro. |
| **Nitro** | A short-duration speed boost activated by the Shift key, with a recharge cooldown. |
| **Handbrake** | A drift-assist control activated by the Space key that reduces rear traction sharply. |
| **PBR** | Physically Based Rendering — a material system using metallic, roughness, and AO maps. |
| **SSR** | Screen-Space Reflections — a post-processing technique for reflective surfaces. |
| **LOD** | Level of Detail — reduced-polygon mesh variants for distant objects. |
| **GPU Instancing** | Rendering many identical meshes in a single draw call using instanced buffers. |
| **GLTF/GLB** | An open 3D asset format used to import Blender-authored models. |
| **Post-Processing** | Full-screen shader passes applied after the main render (bloom, SSR, tone mapping). |
| **Waypoint** | A navigational marker on the Track used by AI Opponent path-following logic. |
| **Race Result** | The final ranking of all 11 competitors after the Race ends. |
| **Surface Type** | The road-friction classification of a Map: dry, wet, or snowy. |

---

## Requirements

### Requirement 1: Game Platform and Session Model

**User Story:** As a player, I want to open the game in my desktop browser and start playing immediately, without any login or account setup.

#### Acceptance Criteria

1.1 THE Game SHALL run entirely in a desktop web browser using WebGL2, requiring no server-side logic, login, registration, or account system.

1.2 THE Game SHALL load from a single static HTML entry point that initialises the Three.js renderer and all game subsystems.

1.3 WHEN the Game is opened, THE Game SHALL display the Main Menu before any race begins.

1.4 THE Game SHALL be a single-player experience with no multiplayer, real-time network calls, or persistent user data storage beyond session memory.

---

### Requirement 2: Main Menu

**User Story:** As a player, I want a clear main menu where I can select a map, choose a vehicle, adjust settings, and start a race.

#### Acceptance Criteria

2.1 WHEN the Main Menu is displayed, THE Game SHALL show a game title, logo, Play button, Map Selection control, Vehicle Selection control, Settings button, and Credits button.

2.2 WHEN the Player activates Map Selection, THE Game SHALL present all five Maps with names, preview images, and brief descriptions.

2.3 WHEN the Player activates Vehicle Selection, THE Game SHALL display available vehicles in a 3D interactive preview that the Player can rotate, with each vehicle's basic specifications shown.

2.4 WHEN the Player activates Settings, THE Game SHALL display controls for graphics quality (Low / Medium / High / Ultra), music volume, sound effects volume, and any applicable sensitivity settings.

2.5 WHEN the Player presses the Play button, THE Game SHALL transition to the selected Map and begin Race initialisation.

---

### Requirement 3: Race Initialisation and Countdown

**User Story:** As a player, I want a proper race start sequence so I know when the race begins.

#### Acceptance Criteria

3.1 WHEN a Race begins, THE Game SHALL display a full-screen countdown showing "3", "2", "1", and "GO!" at one-second intervals before releasing vehicle controls.

3.2 WHILE the countdown is active, THE Game SHALL prevent the Player's Vehicle from accelerating or steering.

3.3 WHEN the countdown completes and "GO!" is shown, THE Game SHALL enable all vehicle controls and begin the Race Timer simultaneously.

3.4 WHEN a Race begins, THE Game SHALL position the Player's Vehicle and all 10 AI Opponents on the starting grid in staggered starting positions on the Track.

---

### Requirement 4: Race System

**User Story:** As a player, I want a complete race loop with laps, checkpoints, position tracking, and a finish condition.

#### Acceptance Criteria

4.1 THE Game SHALL track lap progress by requiring the Player's Vehicle and each AI Opponent to pass all Checkpoints in sequence before crossing the Finish Line to complete a Lap.

4.2 IF a Vehicle crosses the Finish Line without having passed all Checkpoints in the current Lap, THEN THE Game SHALL NOT count that crossing as a completed Lap.

4.3 THE Game SHALL record a Race Timer counting upward from zero from the moment the countdown ends.

4.4 THE Game SHALL continuously calculate and display each competitor's race position (1st through 11th) based on Lap count, Checkpoint progress, and Track distance covered.

4.5 WHEN all Laps are completed by the Player's Vehicle, THE Game SHALL end the Race and display the Race Result screen showing final rankings for all 11 competitors.

4.6 THE Game SHALL support at least 3 configurable Laps per Race.

---

### Requirement 5: Race HUD

**User Story:** As a player, I want real-time race information displayed on screen during a race.

#### Acceptance Criteria

5.1 WHILE a Race is active, THE Game SHALL display a Speedometer showing the Player's Vehicle speed in km/h.

5.2 WHILE a Race is active, THE Game SHALL display the current Lap number and total Laps (e.g., "Lap 2 / 3").

5.3 WHILE a Race is active, THE Game SHALL display the Player's current race position out of total competitors (e.g., "3 / 11").

5.4 WHILE a Race is active, THE Game SHALL display the Race Timer in MM:SS.mmm format.

5.5 WHILE a Race is active, THE Game SHALL display a Minimap showing the Track layout, the Player's Vehicle position, and all AI Opponent positions as distinct markers.

5.6 WHILE a Race is active, THE Game SHALL display a Nitro charge indicator showing current boost availability.

5.7 WHEN the countdown sequence is active, THE Game SHALL display the countdown overlay above all other HUD elements.

---

### Requirement 6: Player Vehicle Controls

**User Story:** As a player, I want responsive keyboard controls that give me precise control over my vehicle.

#### Acceptance Criteria

6.1 WHILE a Race is active, THE Game SHALL map W / Arrow Up to vehicle acceleration, S / Arrow Down to braking and reverse, A / Arrow Left to steer left, D / Arrow Right to steer right, Space to handbrake, Shift to Nitro activation, C to cycle camera views, R to reset vehicle to track position, and ESC to open the Pause Menu.

6.2 WHEN the Player holds the acceleration key, THE Game SHALL increase Vehicle speed according to the Vehicle's acceleration profile and current Surface Type friction.

6.3 WHEN the Player releases all directional inputs, THE Game SHALL apply momentum and inertia so the Vehicle decelerates gradually rather than stopping instantly.

6.4 WHEN the Player activates the Handbrake at speed, THE Game SHALL reduce rear-wheel traction sharply, allowing the Vehicle to drift.

6.5 WHEN the Player activates Nitro, THE Game SHALL apply a temporary speed boost for a fixed duration, deplete the Nitro charge indicator, and prevent re-activation until the charge has regenerated.

6.6 WHEN the Player presses R, THE Game SHALL reposition the Vehicle at the nearest Track checkpoint without ending the Race.

---

### Requirement 7: Vehicle Physics

**User Story:** As a player, I want realistic-feeling vehicle physics that respond convincingly to the road surface and driving inputs.

#### Acceptance Criteria

7.1 THE Game SHALL simulate vehicle acceleration, deceleration, steering, momentum, inertia, wheel rotation, and suspension movement in all Races.

7.2 THE Game SHALL apply speed-dependent steering sensitivity so that steering becomes less sharp at high speed.

7.3 THE Game SHALL implement tire friction and traction that differ between dry, wet, and snowy Surface Types, reducing grip on wet and snowy roads.

7.4 WHERE the Map Surface Type is snowy, THE Game SHALL apply reduced steering response and increased slide distance to simulate ice and snow handling.

7.5 WHERE the Map Surface Type is wet, THE Game SHALL apply moderately reduced grip and increased stopping distance.

7.6 THE Game SHALL detect collisions between Vehicles and track boundaries, environmental objects, and other Vehicles, preventing Vehicles from passing through geometry.

7.7 THE Game SHALL prevent Vehicles from falling through the road surface or leaving the Track boundaries without a physical interaction (e.g., collision or deliberate jump).

---

### Requirement 8: Camera System

**User Story:** As a player, I want multiple camera angles so I can choose how I view my vehicle and the track.

#### Acceptance Criteria

8.1 THE Game SHALL provide three camera modes: third-person chase camera, hood camera, and first-person cockpit camera.

8.2 WHEN the Player presses C, THE Game SHALL cycle to the next camera mode in sequence.

8.3 WHILE in third-person chase camera mode, THE Game SHALL position the camera behind and above the Player's Vehicle, smoothly following its movement and orientation.

8.4 WHILE in hood camera mode, THE Game SHALL position the camera at the front of the Vehicle, looking forward along the direction of travel.

8.5 WHILE in first-person cockpit camera mode, THE Game SHALL position the camera inside the Vehicle cabin, showing the steering wheel and dashboard environment.

---

### Requirement 9: AI Opponents

**User Story:** As a player, I want 10 independent AI opponents that race competitively and behave naturally on the track.

#### Acceptance Criteria

9.1 THE Game SHALL instantiate exactly 10 AI Opponent Vehicles for every Race, each independently following the Track's Waypoint path.

9.2 THE Game SHALL assign each AI Opponent a distinct driving style profile that varies speed, aggression, and cornering behaviour.

9.3 WHEN an AI Opponent approaches a corner, THE Game SHALL calculate an appropriate braking and steering response based on its driving style and the corner's curvature.

9.4 WHEN an AI Opponent detects another Vehicle within a defined proximity, THE Game SHALL attempt to steer around it or adjust speed to avoid collision.

9.5 WHEN an AI Opponent leaves the Track, THE Game SHALL trigger a recovery sequence that returns the Vehicle to the nearest Waypoint within a short time.

9.6 THE Game SHALL enable AI Opponents to overtake each other and the Player when their speed and position allow.

9.7 THE Game SHALL NOT use the Player's position or movement as direct input to AI navigation — AI Opponents must navigate independently via Waypoints.

---

### Requirement 10: Maps and Environments

**User Story:** As a player, I want five visually distinct racing environments, each with a unique feel and challenge.

#### Acceptance Criteria

10.1 THE Game SHALL include exactly five Maps: Green Valley, Desert Circuit, City Night Racing, Snow Mountain, and Rainstorm Highway.

10.2 EACH Map SHALL contain a complete, closed Track with a Finish Line, Checkpoints, defined road boundaries, and collision geometry.

10.3 THE Game SHALL render Green Valley with mountain roads, green landscapes, dense forest, roadside vegetation, hills, clear daytime lighting, and challenging curves and slopes.

10.4 THE Game SHALL render Desert Circuit with sand dunes, rocky formations, dry terrain, warm sunlight, atmospheric dust particles, and wide high-speed road sections.

10.5 THE Game SHALL render City Night Racing with skyscrapers, streetlights, illuminated buildings, neon signs, reflective road surfaces, and nighttime lighting.

10.6 THE Game SHALL render Snow Mountain with snow-covered mountains, pine forests, frozen landscape geometry, cold atmospheric lighting, and snowy roads with reduced grip (Surface Type: snowy).

10.7 THE Game SHALL render Rainstorm Highway with heavy rainfall particles, cloudy skies, wet reflective asphalt, water puddles, rain splash effects, thunderstorm atmosphere, occasional lightning flashes, and reduced road grip (Surface Type: wet).

10.8 WHEN the Player selects a Map, THE Game SHALL load all assets for that Map before beginning the Race initialisation sequence, displaying a loading screen with progress indication.

---

### Requirement 11: Advanced Rendering

**User Story:** As a player, I want the game to look impressive and visually varied using modern real-time rendering techniques.

#### Acceptance Criteria

11.1 THE Game SHALL use Three.js with a WebGL2 renderer as the primary 3D rendering pipeline.

11.2 THE Game SHALL implement PBR materials with metallic, roughness, and ambient occlusion maps on Vehicles and key environmental surfaces.

11.3 THE Game SHALL apply normal maps to Vehicles, roads, buildings, and environmental objects to add surface detail without increasing polygon count.

11.4 THE Game SHALL use GPU Instancing for repeated environmental objects including trees, rocks, streetlights, and buildings.

11.5 THE Game SHALL render volumetric-style clouds or procedural cloud geometry appropriate to each Map's atmosphere, including dense storm clouds on Rainstorm Highway.

11.6 THE Game SHALL implement real-time directional shadow maps with shadows cast by Vehicles, environmental objects, and roadside geometry.

11.7 THE Game SHALL implement a global illumination approximation using baked lighting, light probes, or screen-space techniques to improve indirect lighting realism.

11.8 THE Game SHALL implement Screen-Space Reflections (SSR) on reflective surfaces including vehicle paint, glass, and wet road surfaces.

11.9 WHERE the Map is Rainstorm Highway, THE Game SHALL make road SSR reflections particularly prominent to reflect the wet environment.

11.10 THE Game SHALL implement post-processing bloom applied to headlights, taillights, neon signs, and bright light sources without reducing scene visibility.

11.11 THE Game SHALL implement frustum culling and LOD meshes for distant objects to maintain rendering performance.

---

### Requirement 12: Particle Systems

**User Story:** As a player, I want convincing particle effects that make the racing feel alive and reactive.

#### Acceptance Criteria

12.1 THE Game SHALL emit exhaust smoke particles from each Vehicle's exhaust, with intensity proportional to engine acceleration.

12.2 WHEN the Player's Vehicle or an AI Opponent drifts, THE Game SHALL emit tire smoke particles from the rear wheels.

12.3 WHERE the Map is Desert Circuit, THE Game SHALL emit ambient dust particles from the terrain and from Vehicle wheels.

12.4 WHERE the Map is Rainstorm Highway, THE Game SHALL emit continuous rain droplet particles and water splash particles when Vehicles pass through puddles.

12.5 WHERE the Map is Snow Mountain, THE Game SHALL emit snow particles from the environment and snow spray from Vehicle wheels.

12.6 WHEN a Vehicle collision occurs, THE Game SHALL emit spark particles at the point of impact.

12.7 WHEN Nitro is activated, THE Game SHALL emit intensified exhaust particles from the Vehicle.

---

### Requirement 13: Sound Design

**User Story:** As a player, I want immersive audio that responds to driving events and the racing environment.

#### Acceptance Criteria

13.1 THE Game SHALL play engine audio that varies in pitch and volume with the Vehicle's current speed and acceleration state.

13.2 WHEN a Vehicle drifts, THE Game SHALL play tire screeching audio.

13.3 WHEN a Vehicle collision occurs, THE Game SHALL play a collision impact sound.

13.4 THE Game SHALL play gear-shift audio effects during acceleration.

13.5 WHEN Nitro is activated, THE Game SHALL play a distinct nitro activation sound.

13.6 THE Game SHALL play ambient environmental audio appropriate to the active Map.

13.7 WHERE the Map is Rainstorm Highway, THE Game SHALL play rain, thunder, and storm ambient audio.

13.8 THE Game SHALL play background racing music throughout all Races.

13.9 THE Game SHALL provide separate volume controls for music and sound effects, accessible from the Settings screen and the Pause Menu.

---

### Requirement 14: Pause, Restart, and Menu Navigation

**User Story:** As a player, I want to pause, restart, or quit a race at any time without losing control of the application.

#### Acceptance Criteria

14.1 WHEN the Player presses ESC during a Race, THE Game SHALL pause the Race, freeze all Vehicle physics and AI logic, and display a Pause Menu.

14.2 WHILE the Pause Menu is displayed, THE Game SHALL offer Resume, Restart Race, and Return to Main Menu options.

14.3 WHEN the Player selects Resume, THE Game SHALL unpause the Race, restoring all physics, AI, and timers to their pre-pause state.

14.4 WHEN the Player selects Restart Race, THE Game SHALL reset all Vehicles, the Race Timer, lap counters, and position tracking to their initial states and replay the starting countdown.

14.5 WHEN the Player selects Return to Main Menu, THE Game SHALL unload Race assets and display the Main Menu.

14.6 WHEN the Race Result screen is displayed, THE Game SHALL offer Play Again and Return to Main Menu options.

---

### Requirement 15: Graphics Quality Settings

**User Story:** As a player, I want to adjust visual quality to match my hardware capability.

#### Acceptance Criteria

15.1 THE Game SHALL support four graphics quality presets: Low, Medium, High, and Ultra.

15.2 WHERE the quality preset is Low, THE Game SHALL disable SSR, reduce shadow resolution, disable bloom, and reduce particle counts.

15.3 WHERE the quality preset is Medium, THE Game SHALL enable low-resolution shadows, basic bloom, and reduced particle counts, with SSR disabled.

15.4 WHERE the quality preset is High, THE Game SHALL enable full shadows, bloom, moderate particle counts, and SSR.

15.5 WHERE the quality preset is Ultra, THE Game SHALL enable all graphical features at maximum quality including high-resolution shadows, full particle systems, SSR, volumetric clouds, and global illumination approximation.

15.6 WHEN the Player changes the graphics quality preset, THE Game SHALL apply the new settings without requiring a page reload.

---

### Requirement 16: Asset Pipeline and Project Structure

**User Story:** As a developer, I want a well-organised project with clear separation of concerns and documented build/deploy instructions.

#### Acceptance Criteria

16.1 THE Game SHALL load Vehicle and environmental 3D models in GLTF/GLB format exported from Blender.

16.2 THE Game SHALL organise source code into separate modules covering vehicle physics, AI logic, track systems, rendering, audio, and UI.

16.3 THE Game SHALL include a loading screen with a visible progress indicator that reflects asset load percentage before each Race.

16.4 THE Game SHALL include a README with instructions to run the project locally using a static file server and to deploy to Vercel or equivalent static hosting.

16.5 THE Game SHALL target a minimum of 60 FPS on typical modern desktop hardware when using the High quality preset.
