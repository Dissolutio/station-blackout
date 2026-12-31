/** JSON tuple in world metres: [x, y, z], where y is 0 on the station deck. */
export type Vec3 = readonly [x: number, y: number, z: number];

export interface RectXZ {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export type RoomId = "hub" | "hydroponics" | "reactor" | "bio-lab" | "comms";
export type CorridorId = "north-hall" | "east-hall" | "south-hall" | "west-hall";
export type StationAreaId = RoomId | CorridorId;
export type UpgradeKind = "hydro" | "reactor" | "bio" | "comms";

export interface RoomGeometry {
  readonly id: RoomId;
  readonly label: string;
  readonly bounds: RectXZ;
}

export interface CorridorGeometry {
  readonly id: CorridorId;
  readonly label: string;
  readonly bounds: RectXZ;
}

export interface Obstacle {
  readonly id: string;
  readonly kind: "crate" | "console" | "bulkhead" | "rack" | "machinery";
  readonly bounds: RectXZ;
  readonly blocksMovement: boolean;
  readonly blocksSound: boolean;
}

export interface Doorway {
  readonly id: string;
  readonly position: Vec3;
  readonly connects: readonly [StationAreaId, StationAreaId];
}

export interface StationMap {
  readonly bounds: RectXZ;
  readonly rooms: readonly RoomGeometry[];
  readonly corridors: readonly CorridorGeometry[];
  readonly doorways: readonly Doorway[];
  readonly obstacles: readonly Obstacle[];
}

export interface PlayerInteraction {
  readonly kind: "seal" | "upgrade" | null;
  readonly targetId: string | null;
  /** Saved continuous interaction time in seconds. */
  readonly progress: number;
}

export interface PlayerState {
  readonly id: string;
  readonly position: Vec3;
  /** Radians clockwise from north (-Z); 0 faces north and +π/2 faces east (+X). */
  readonly heading: number;
  readonly room: RoomId;
  readonly upgrades: readonly UpgradeKind[];
  readonly interaction: PlayerInteraction;
  readonly scanRange: number;
  /** Remaining scan flash time in seconds. */
  readonly scanPulse: number;
  readonly scanHeld: boolean;
  readonly moveBlocked: boolean;
  readonly communicatorMode: "inside" | "outside";
}

export interface LeakState {
  readonly id: string;
  /** Authoritative position; never included in audio observations when occluded. */
  readonly position: Vec3;
  readonly room: StationAreaId;
  readonly drainRate: number;
  readonly spawnAt: number;
  readonly active: boolean;
  readonly sealed: boolean;
  readonly activeElapsed: number;
  /** Saved hold-E progress in seconds, 0..sealDuration. */
  readonly sealProgress: number;
  readonly foundBy: readonly string[];
}

export interface UpgradeState {
  readonly id: string;
  readonly kind: UpgradeKind;
  readonly position: Vec3;
  readonly room: RoomId;
  readonly collected: boolean;
}

export interface GameStats {
  readonly scans: number;
  readonly collisions: number;
  readonly collisionTimes: readonly number[];
  readonly leaksFound: number;
  readonly leaksSealed: number;
  readonly upgradesCollected: number;
  readonly scanTimes: readonly number[];
  /** Seconds from each leak opening until its first discovery by any player. */
  readonly findTimes: readonly number[];
  readonly sealTimes: readonly number[];
  readonly startedAt: number;
  readonly finishedAt?: number;
}

export type GameMode = "standard" | "practice";
export type GamePhase =
  | "prep"
  | "klaxon"
  | "emergency"
  | "practice"
  | "won"
  | "lost"
  | "paused";

/** Values are JSON-serializable and can be edited by the in-game tuning panel. */
export interface GameTuning {
  /** Fixed simulation frequency, in ticks per second. */
  readonly tickRate: number;
  /** Preparation phase length, seconds. */
  readonly prepDuration: number;
  /** Warning klaxon phase length, seconds. */
  readonly klaxonDuration: number;
  /** Timed emergency phase length, seconds. */
  readonly emergencyDuration: number;
  /** Delay between scheduled leaks, seconds. */
  readonly leakSpawnInterval: number;
  /** Linear drain-ramp duration for each leak, seconds. */
  readonly leakDuration: number;
  /** Leak starting integrity drain, integrity-points per second. */
  readonly leakDrainMin: number;
  /** Leak maximum integrity drain, integrity-points per second. */
  readonly leakDrainMax: number;
  /** Initial station integrity, integrity points. */
  readonly initialIntegrity: number;
  /** Suit forward/backward movement speed, metres per second. */
  readonly moveSpeed: number;
  /** Alternate lateral movement speed, metres per second. */
  readonly strafeSpeed: number;
  /** Rotation per discrete turn input, degrees. */
  readonly turnStepDegrees: number;
  /** Player collision capsule radius, metres. */
  readonly playerRadius: number;
  /** Maximum player-to-leak sealing distance, metres. */
  readonly sealDistance: number;
  /** Maximum angular error while sealing, degrees. */
  readonly sealFacingDegrees: number;
  /** Required continuous hold-E time to seal, seconds. */
  readonly sealDuration: number;
  /** Maximum player-to-upgrade collection distance, metres. */
  readonly upgradeDistance: number;
  /** Maximum angular error while collecting an upgrade, degrees. */
  readonly upgradeFacingDegrees: number;
  /** Required continuous hold-E time to collect an upgrade, seconds. */
  readonly upgradeDuration: number;
  /** Default LOS scan range, metres. */
  readonly normalScanRange: number;
  /** LOS scan range with Bio upgrade, metres. */
  readonly bioScanRange: number;
  /** Duration of the scan flash, seconds. */
  readonly scanDuration: number;
  /** Maximum route distance at which coolant leaks are audible, metres. */
  readonly audioHearingRange: number;
  /** Aim confirmation entry threshold, degrees. */
  readonly aimEnterDegrees: number;
  /** Aim confirmation exit hysteresis threshold, degrees. */
  readonly aimExitDegrees: number;
  /** Simulation time multiplier for developer tooling, unitless. */
  readonly timeScale: number;
}

export interface GameState {
  readonly seed: number;
  readonly rngState: number;
  readonly tick: number;
  /** Fractional fixed-tick remainder. */
  readonly accumulator: number;
  readonly mode: GameMode;
  readonly phase: GamePhase;
  readonly phaseBeforePause?: GamePhase;
  /** Seconds since this run began. */
  readonly elapsed: number;
  readonly phaseElapsed: number;
  readonly emergencyElapsed: number;
  readonly integrity: number;
  readonly players: readonly PlayerState[];
  readonly leaks: readonly LeakState[];
  readonly upgrades: readonly UpgradeState[];
  readonly map: StationMap;
  readonly stats: GameStats;
  readonly tuning: GameTuning;
  readonly timeScale: number;
  readonly forecastRooms: readonly RoomId[];
  readonly communicatorText: string;
  readonly communicatorTimer: number;
  readonly klaxonPlayed: boolean;
  readonly nextPipAt: number;
}

export interface PlayerInput {
  /** W/S; signed forward/backward input. */
  readonly move?: -1 | 0 | 1;
  /** Optional lateral movement for alternate controls. */
  readonly strafe?: -1 | 0 | 1;
  /** A/D; one 15-degree step per nonzero input tick. */
  readonly turnSteps?: -1 | 0 | 1;
  readonly holdInteract?: boolean;
  /** One-shot trigger, not a held state. */
  readonly scan?: boolean;
  readonly communicate?: boolean;
  readonly status?: boolean;
  readonly pause?: boolean;
  readonly restart?: boolean;
}

export interface CollisionEvent {
  readonly type: "collision";
  readonly tick: number;
  readonly playerId: string;
  /** Horizontal surface normal; no collision position is exposed. */
  readonly normal: Readonly<{ x: number; z: number }>;
}

export interface ScanObject {
  readonly id: string;
  readonly kind: "leak" | "upgrade" | "obstacle" | "doorway";
  readonly position: Vec3;
  readonly room: StationAreaId;
  readonly distance: number;
  readonly bearingDegrees: number;
  readonly relativeDirection: "ahead" | "right" | "behind" | "left";
  readonly label: string;
}

export interface ScanResult {
  readonly playerId: string;
  readonly tick: number;
  readonly range: number;
  readonly objects: readonly ScanObject[];
  readonly nearestWall?: Readonly<{
    distance: number;
    bearingDegrees: number;
    relativeDirection: "ahead" | "right" | "behind" | "left";
  }>;
  readonly text: string;
}

export interface LeakAudioSource {
  readonly id: string;
  readonly apparentPosition: Vec3;
  /** Normalized world-space direction from the listener, with y omitted. */
  readonly bearing: Readonly<{ x: number; z: number }>;
  readonly pathDistance: number;
  readonly occluded: boolean;
  readonly urgency: number;
  readonly sealProgress: number;
}

export interface InteractiveAudioSource {
  readonly id: string;
  readonly kind: "leak" | "upgrade";
  readonly apparentPosition: Vec3;
  readonly bearing: Readonly<{ x: number; z: number }>;
  readonly pathDistance: number;
  readonly occluded: boolean;
  readonly urgency: number;
  readonly progress: number;
}

export interface AmbienceAudioSource {
  /** Stable area identifier, suitable for retaining a continuous audio voice. */
  readonly id: string;
  readonly area: StationAreaId;
  /** Room timbre; halls use the timbre of their connecting bay. */
  readonly room: RoomId;
  readonly apparentPosition: Vec3;
  readonly pathDistance: number;
  readonly occluded: boolean;
  /** Relative mix level before distance and communicator attenuation. */
  readonly gain: number;
}

export interface AudioScene {
  readonly tick: number;
  readonly listener: Readonly<{
    id: string;
    position: Vec3;
    forward: Vec3;
    up?: Vec3;
  }>;
  readonly leaks: readonly LeakAudioSource[];
  readonly interactives: readonly InteractiveAudioSource[];
  readonly ambienceSources: readonly AmbienceAudioSource[];
  readonly room: RoomId;
  readonly ambienceGain: number;
  readonly klaxonActive: boolean;
  /** Nearest interactive source's signed relative angle and apparent position. */
  readonly aim?: Readonly<{ angleDegrees: number; position: Vec3 }>;
  readonly speechActive?: boolean;
  readonly speechIntelligible: boolean;
  readonly speechText?: string;
  readonly communicatorMode: "inside" | "outside";
  /** World audio mix level while the communicator mode is active. */
  readonly worldMuffle: number;
}

export interface GameEventCollision {
  readonly type: "collision";
  readonly tick: number;
  readonly playerId: string;
  readonly normal: Readonly<{ x: number; z: number }>;
}

export interface GameEventScan {
  readonly type: "scan";
  readonly tick: number;
  readonly playerId: string;
  readonly result: ScanResult;
}

export interface GameEventLeakFound {
  readonly type: "leak-found";
  readonly tick: number;
  readonly playerId: string;
  readonly leakId: string;
  /** Seconds since this leak opened, at discovery. */
  readonly timeSinceOpen: number;
}

export interface GameEventLeakSealed {
  readonly type: "leak-sealed";
  readonly tick: number;
  readonly playerId: string;
  readonly leakId: string;
  readonly elapsed: number;
  /** Seconds since this leak opened, at sealing. */
  readonly timeSinceOpen: number;
}

export interface GameEventUpgradeCollected {
  readonly type: "upgrade-collected";
  readonly tick: number;
  readonly playerId: string;
  readonly upgradeId: string;
  readonly upgrade: UpgradeKind;
}

export interface GameEventPhaseChanged {
  readonly type: "phase-changed";
  readonly tick: number;
  readonly phase: GamePhase;
}

export interface GameEventIntegrity {
  readonly type: "integrity";
  readonly tick: number;
  readonly value: number;
}

export interface GameEventOutcome {
  readonly type: "win" | "loss";
  readonly tick: number;
  readonly reason: string;
}

export interface GameEventCommunication {
  readonly type: "communication";
  readonly tick: number;
  readonly playerId: string;
  readonly text: string;
}

export interface GameEventCommunicatorToggled {
  readonly type: "communicator-toggled";
  readonly tick: number;
  readonly playerId: string;
  readonly mode: "inside" | "outside";
  readonly text: string;
}

export interface GameEventStatus {
  readonly type: "status";
  readonly tick: number;
  readonly playerId: string;
  readonly text: string;
}

export type GameEvent =
  | GameEventCollision
  | GameEventScan
  | GameEventLeakFound
  | GameEventLeakSealed
  | GameEventUpgradeCollected
  | GameEventPhaseChanged
  | GameEventIntegrity
  | GameEventOutcome
  | GameEventCommunication
  | GameEventCommunicatorToggled
  | GameEventStatus;

export interface ScanEntry {
  readonly id: string;
  readonly kind: ScanObject["kind"];
  readonly label: string;
  readonly distance: number;
  readonly bearingDegrees: number;
  readonly relativeDirection: ScanObject["relativeDirection"];
  readonly room: StationAreaId;
}

export interface GameDebugControls {
  readonly timeScale?: number;
  readonly skipToPhase?: GamePhase;
}

export interface CreateGameOptions {
  readonly mode?: GameMode;
  readonly playerCount?: 1 | 2 | 3 | 4;
  readonly tuning?: Partial<GameTuning>;
}
