import { Vector3 } from 'three/webgpu';
import { ApartmentNavigation, DOG_BED, WATER_BOWL, HALF_WIDTH } from './navigation';
import { FetchBall, sweepBall } from './ballPhysics';
import type { DrinkingWater } from './waterBowl';

type Visitor = { position: Vector3; forward: Vector3 };
export type ShibaMode = 'companion' | 'chase' | 'pickup' | 'return' | 'offer' | 'giveUp' | 'drinkApproach' | 'drink' | 'eat' | 'windowApproach' | 'windowJump' | 'outside';
const GIVE_UP_SECONDS = 1.6;
const PICKUP_SPEED = .85;
const TURN_RATE = 3.6;

/** Intent and floor movement are independent of the animation rig and browser input. */
export class ShibaBehavior {
  readonly position = new Vector3(DOG_BED.x, 0.065, DOG_BED.z);
  heading = 0.6;
  animation = 'Idle_2_HeadLow';
  mode: ShibaMode = 'companion';
  headShake = 0;
  locomotionSpeed = 0;
  private speed = 0;
  private running = false;
  private readonly pursuit = new Vector3();
  private time = 0;
  private until = 0;
  private nextDrink = 20;
  private wasActive = false;
  private greet = true;
  private greetingUntil = 0;
  visible = true;
  private readonly toys: readonly FetchBall[];
  private readonly seenThrows = new Map<FetchBall, number>();
  private ball: FetchBall;
  private readonly launchSpot = new Vector3();
  private readonly jumpStart = new Vector3();
  private readonly jumpVelocity = new Vector3();
  private jumpTime = 0;
  get targetKind() { return this.ball.kind; }
  private nextPlan = 0;
  private goal = new Vector3(99, 0, 99);
  private path: { x: number; z: number }[] = [];
  private waypoint = 0;
  private pathRevision = -1;
  private blockedFor = 0;
  private chaseStarted = 0;
  private lastProgress = 0;
  private progressPosition = new Vector3();
  private progressBall = new Vector3();
  private readonly route: ReturnType<ApartmentNavigation['dogNavigator']>;
  private readonly drinkGoal = new Vector3();
  private readonly drinkWater = new Vector3(99, 0, 99);

  constructor(private readonly nav: ApartmentNavigation, toys: FetchBall | readonly FetchBall[],
    private readonly water: DrinkingWater = {
      collider: nav.collisionBoxes.find(b => b.x0 < WATER_BOWL.x && b.x1 > WATER_BOWL.x && b.z0 < WATER_BOWL.z && b.z1 > WATER_BOWL.z && b.y1 < .2),
      drinkingPosition: () => new Vector3(WATER_BOWL.x, .086, WATER_BOWL.z),
    }) {
    this.toys = Array.isArray(toys) ? toys : [toys as FetchBall];
    this.ball = this.toys[0];
    this.route = nav.dogNavigator(0.25);
  }

  /** Reset intent while retaining the navigator's grid and search buffers. */
  reset() {
    this.position.set(DOG_BED.x, .065, DOG_BED.z);
    this.heading = .6; this.animation = 'Idle_2_HeadLow'; this.mode = 'companion'; this.visible = true;
    this.speed = this.locomotionSpeed = 0; this.running = false; this.pursuit.set(0, 0, 0);
    this.headShake = this.time = this.until = this.greetingUntil = this.jumpTime = 0;
    this.nextDrink = 20; this.wasActive = false; this.greet = true;
    this.ball = this.toys[0]; this.seenThrows.clear();
    this.launchSpot.set(0, 0, 0); this.jumpStart.set(0, 0, 0); this.jumpVelocity.set(0, 0, 0);
    this.path = []; this.waypoint = this.nextPlan = this.blockedFor = this.chaseStarted = this.lastProgress = 0;
    this.progressPosition.set(0, 0, 0); this.progressBall.set(0, 0, 0);
    this.drinkGoal.set(0, 0, 0); this.drinkWater.set(99, 0, 99);
    // Already resting at his bed: defer refreshing changed obstacles until a
    // real destination is requested, rather than pathfinding on the exit frame.
    this.goal.set(DOG_BED.x, 0, DOG_BED.z); this.pathRevision = this.nav.version;
  }

  private planDrink(water: Vector3) {
    const solids = this.nav.collisionBoxes.filter(b => b !== this.water.collider);
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      const goal = water.clone().add(new Vector3(Math.cos(angle) * .39, 0, Math.sin(angle) * .39)).setY(0);
      if (!this.nav.canStandDog(goal.x, goal.z)) continue;
      const mouth = goal.clone().setY(.24);
      if (sweepBall(mouth, water.clone().sub(mouth), solids, 0)) continue;
      const route = this.route(this.position, goal), end = route.at(-1);
      if (!end || Math.hypot(end.x - goal.x, end.z - goal.z) > .025) continue;
      this.drinkGoal.copy(goal); this.drinkWater.copy(water); return true;
    }
    return false;
  }

  private clearMovingObstacles() {
    const safe = this.nav.recoverDogPosition(this.position);
    if (safe) { this.position.x = safe.x; this.position.z = safe.z; this.goal.set(99, 0, 99); }
  }

  private pursuitStalled(trackToy: boolean) {
    if (this.position.distanceToSquared(this.progressPosition) > .12 ** 2 ||
      (trackToy && this.ball.position.distanceToSquared(this.progressBall) > .1 ** 2)) {
      this.lastProgress = this.time;
      this.progressPosition.copy(this.position); this.progressBall.copy(this.ball.position);
    }
    return this.time - this.lastProgress > 3 || this.time - this.chaseStarted > 25;
  }

  /** Check the actual ballistic arc using a body-sized sweep, including furniture and the window frame. */
  private windowJumpVelocity(start: Vector3) {
    const pane = this.ball.escapedThrough;
    if (!pane) return;
    const crossZ = Math.max(pane.z0 + .28, Math.min(pane.z1 - .28, pane.crossZ));
    const crossY = Math.max(pane.bottom + .13, Math.min(1.55, pane.top - .65));
    const velocity = new Vector3((pane.side * HALF_WIDTH - start.x) / .42,
      (crossY - start.y) / .42 + 4.905 * .42, (crossZ - start.z) / .42);
    const boxes = this.ball.boxes, radius = .24, previous = start.clone().add(new Vector3(0, .31, 0));
    // A sphere sweep only detects entry, so also reject an initially overlapping body.
    if (boxes.some(b => b.enabled !== false && previous.x > b.x0 - radius && previous.x < b.x1 + radius &&
      previous.y > b.y0 - radius && previous.y < b.y1 + radius && previous.z > b.z0 - radius && previous.z < b.z1 + radius)) return;
    const duration = .42 + .3 / Math.max(.1, Math.abs(velocity.x)), next = new Vector3(), delta = new Vector3();
    for (let i = 1; i <= 24; i++) {
      const t = duration * i / 24;
      next.copy(start).addScaledVector(velocity, t); next.y += .31 - 4.905 * t * t;
      if (sweepBall(previous, delta.copy(next).sub(previous), boxes, radius)) return;
      previous.copy(next);
    }
    return velocity;
  }

  private setMode(mode: ShibaMode, duration = 0) {
    this.mode = mode;
    this.until = this.time + duration;
    this.path = [];
    this.nextPlan = 0;
    this.blockedFor = 0;
    this.goal.set(99, 0, 99);
    if (mode === 'chase' || mode === 'windowApproach') {
      this.chaseStarted = this.lastProgress = this.time;
      this.progressPosition.copy(this.position);
      this.progressBall.copy(this.ball.position);
      this.pursuit.copy(this.ball.position);
    }
  }

  update(dt: number, visitor: Visitor | null) {
    const step = Math.min(dt, 0.09);
    this.time += step;
    this.headShake = 0;
    const p = visitor?.position;
    if (!!p !== this.wasActive) {
      this.wasActive = !!p;
      this.greet = true;
      this.nextDrink = this.time + 20;
      if (!p) {
        for (const toy of this.toys) {
          if (toy.carrier === 'dog') toy.drop();
          toy.fetchRequested = false;
          this.seenThrows.set(toy, toy.throwId);
        }
        if (!['windowJump', 'outside'].includes(this.mode)) this.setMode('companion');
      } else if (['windowJump', 'outside'].includes(this.mode)) {
        this.position.set(DOG_BED.x, .065, DOG_BED.z); this.visible = true;
        this.setMode('companion');
      }
    }
    if (p && this.mode !== 'windowJump' && this.mode !== 'outside') {
      const thrown = this.toys.filter(toy => toy.throwId !== (this.seenThrows.get(toy) ?? 0));
      const latest = thrown.sort((a, b) => b.throwOrder - a.throwOrder)[0];
      for (const toy of thrown) this.seenThrows.set(toy, toy.throwId);
      if (latest?.fetchRequested && latest.dogInterested && !latest.consumed) {
        if (this.ball !== latest) {
          if (this.ball.carrier === 'dog') this.ball.drop();
          this.ball.fetchRequested = false;
        }
        this.ball = latest; this.greet = false; this.setMode('chase');
      }
    }
    if (!this.ball.dogInterested && !['windowJump', 'outside'].includes(this.mode)) {
      this.ball.fetchRequested = false;
      if (['chase', 'pickup', 'return', 'offer', 'giveUp', 'eat', 'windowApproach'].includes(this.mode)) this.setMode('companion');
    }
    if (p && this.ball.carrier === 'player' && ['chase', 'pickup', 'return', 'offer', 'giveUp', 'eat', 'windowApproach'].includes(this.mode)) {
      this.setMode('companion');
    }

    // A deliberate leap is the only movement allowed to cross the safety wall.
    // Keep the player indoors; the companion stays away until the next visit.
    if (this.mode === 'windowJump') {
      this.jumpTime += step;
      this.position.copy(this.jumpStart).addScaledVector(this.jumpVelocity, this.jumpTime);
      this.position.y -= 4.905 * this.jumpTime ** 2;
      this.heading = Math.atan2(this.jumpVelocity.x, this.jumpVelocity.z);
      this.animation = 'Gallop_Jump';
      if (this.jumpTime > 1.1) this.ball.consume();
      if (this.jumpTime > 1.6) { this.visible = false; this.setMode('outside'); }
      return;
    }
    if (this.mode === 'outside') return;
    this.clearMovingObstacles();
    const waterPosition = this.water.drinkingPosition();
    if (['drinkApproach', 'drink'].includes(this.mode) && (!waterPosition ||
      (waterPosition.distanceToSquared(this.drinkWater) > .03 ** 2 && !this.planDrink(waterPosition)))) {
      this.nextDrink = this.time + 5; this.setMode('companion');
    }
    const target = new Vector3(DOG_BED.x, 0, DOG_BED.z);
    let face: Vector3 | null = p ?? null;
    let pause = false;
    let pose = p ? 'Idle_2' : 'Idle_2_HeadLow';
    if (p && visitor) {
      if (this.mode === 'companion' && this.time > this.nextDrink && !this.ball.carrier && !this.ball.fetchRequested) {
        this.nextDrink = this.time + 5;
        if (waterPosition && this.planDrink(waterPosition)) this.setMode('drinkApproach');
      }
      if (this.mode === 'chase' && this.ball.kind === 'steak' && this.ball.escapedThrough) {
        const pane = this.ball.escapedThrough;
        const z = Math.max(pane.z0 + .28, Math.min(pane.z1 - .28, pane.crossZ));
        const desired = new Vector3(pane.side * (HALF_WIDTH - 1.3), 0, z);
        // A small high transom may pass a steak, but cannot fit the companion.
        const fitsDog = pane.top - pane.bottom >= .78 && pane.bottom <= 1.5;
        const route = fitsDog ? this.route(this.position, desired) : [];
        const reachable = route.at(-1);
        if (reachable && Math.hypot(reachable.x - desired.x, reachable.z - desired.z) < .18 &&
          this.windowJumpVelocity(new Vector3(reachable.x, .018, reachable.z))) {
          this.launchSpot.set(reachable.x, 0, reachable.z); this.setMode('windowApproach');
        } else this.setMode('giveUp', GIVE_UP_SECONDS);
      }
      if (this.mode === 'windowApproach') {
        target.copy(this.launchSpot); face = this.ball.position;
        if (Math.hypot(target.x - this.position.x, target.z - this.position.z) < .06) {
          const velocity = this.windowJumpVelocity(this.position);
          if (velocity) {
            this.jumpStart.copy(this.position); this.jumpTime = 0; this.jumpVelocity.copy(velocity);
            this.setMode('windowJump'); this.animation = 'Gallop_Jump'; return;
          }
          this.setMode('giveUp', GIVE_UP_SECONDS);
        }
        if (this.pursuitStalled(false)) this.setMode('giveUp', GIVE_UP_SECONDS);
      }
      if (this.mode === 'chase') {
        const dist = Math.hypot(this.ball.position.x - this.position.x, this.ball.position.z - this.position.z);
        // Lead a moving toy a little, then filter its destination so tiny bounces
        // do not alternate left/right steering. Close approaches use arrival braking.
        const predicted = this.ball.position.clone().addScaledVector(this.ball.velocity, Math.min(.45, dist / 2.6)).setY(0);
        this.pursuit.lerp(predicted, 1 - Math.exp(-step * 8));
        const away = this.position.clone().sub(this.pursuit).setY(0);
        const standOff = Math.min(.3, away.length());
        target.copy(this.pursuit).addScaledVector(away.normalize(), standOff).setY(0);
        face = this.ball.position;
        // The nose can reach beyond the body collider, but never through a solid.
        const aim = Math.atan2(this.ball.position.x - this.position.x, this.ball.position.z - this.position.z);
        const facing = Math.abs(Math.atan2(Math.sin(aim - this.heading), Math.cos(aim - this.heading)));
        if (dist < .52 && this.ball.position.y < .7 && this.ball.velocity.length() < PICKUP_SPEED && facing < .65 &&
          this.ball.clearLine(this.position.clone().setY(0.4), this.ball.position)) {
          this.setMode('pickup', .32);
        } else {
          // Measure actual travel, not distance-to-ball: a valid route may first
          // take him away from the toy to go around the sofa or through a door.
          if (this.pursuitStalled(true)) this.setMode('giveUp', GIVE_UP_SECONDS);
        }
      }
      if (this.mode === 'pickup') {
        pause = true; pose = 'Idle_2_HeadLow'; face = this.ball.position;
        if (this.position.clone().setY(this.ball.position.y).distanceTo(this.ball.position) > .8 || this.ball.velocity.length() > 1.6 ||
          !this.ball.clearLine(this.position.clone().setY(0.4), this.ball.position)) this.setMode('chase');
        else if (this.time >= this.until) { this.ball.takeByDog(); this.setMode(this.ball.kind === 'steak' ? 'eat' : 'return', 2.4); }
      }
      if (this.mode === 'eat') {
        pause = true; pose = 'Eating';
        if (this.time >= this.until) {
          this.ball.consume(); this.setMode('companion'); this.greetingUntil = this.time + 1.2;
          this.nextDrink = this.time + 5;
        }
      }
      if (this.mode === 'giveUp') {
        pause = true; pose = 'Idle_2_HeadLow'; face = this.ball.position;
        const phase = Math.max(0, Math.min(1, 1 - (this.until - this.time) / GIVE_UP_SECONDS));
        // Exactly two left/right cycles, with a soft start and finish.
        this.headShake = Math.sin(phase * 4 * Math.PI) * Math.min(1, phase * 8, (1 - phase) * 8) * 0.35;
        if (this.time >= this.until) {
          this.ball.fetchRequested = false;
          this.setMode('companion');
          this.nextDrink = Math.max(this.nextDrink, this.time + 9);
          this.greetingUntil = this.time + 0.5;
        }
      }
      if (this.mode === 'return') {
        const away = this.position.clone().sub(p).setY(0).normalize();
        target.copy(p).addScaledVector(away, 0.86).setY(0);
        if (Math.hypot(p.x - this.position.x, p.z - this.position.z) < 1.18) this.setMode('offer', 0.75);
      }
      if (this.mode === 'offer') {
        pause = true; pose = 'Idle_2_HeadLow';
        if (this.time >= this.until) {
          this.ball.drop();
          this.nextDrink = Math.max(this.nextDrink, this.time + 9);
          this.setMode('companion');
          this.greetingUntil = this.time + 1.2;
        }
      }
      if (this.mode === 'drinkApproach') {
        target.copy(this.drinkGoal);
        face = waterPosition;
        if (Math.hypot(target.x - this.position.x, target.z - this.position.z) < .004) this.setMode('drink', 4.2);
      }
      if (this.mode === 'drink') {
        face = waterPosition;
        if (Math.hypot(this.drinkGoal.x - this.position.x, this.drinkGoal.z - this.position.z) > .06) this.setMode('drinkApproach');
        else if (this.time >= this.until) { this.nextDrink = this.time + 48; this.setMode('companion'); }
        else { pause = true; pose = 'Idle_2_HeadLow'; }
      }
      if (this.mode === 'companion') {
        target.copy(p).addScaledVector(visitor.forward, 2.1);
        target.x += visitor.forward.z * 0.64; target.z -= visitor.forward.x * 0.64;
        const safe = this.nav.moveDog(p.toArray(), target.toArray(), 0.32, 0.65);
        target.set(safe[0], 0, safe[1]);
        if (this.time < this.greetingUntil) { pause = true; pose = 'Idle_2_HeadLow'; }
      }
    }

    const replanDistance = this.mode === 'chase' ? .06 : .15;
    if (!pause && this.time >= this.nextPlan &&
      (this.goal.distanceToSquared(target) > replanDistance ** 2 || this.pathRevision !== this.nav.version)) {
      this.path = this.route(this.position, target); this.waypoint = 0;
      this.pathRevision = this.nav.version;
      this.goal.copy(target); this.nextPlan = this.time + (this.mode === 'chase' ? .18 : .35);
    }
    let next = pause ? undefined : this.path[this.waypoint];
    while (next && Math.hypot(next.x - this.position.x, next.z - this.position.z) < (this.mode === 'drinkApproach' ? .002 : .008)) next = this.path[++this.waypoint];
    let heading = this.heading;
    this.locomotionSpeed = 0;
    if (next) {
      const delta = new Vector3(next.x - this.position.x, 0, next.z - this.position.z);
      const hurry = ['chase', 'windowApproach'].includes(this.mode) || (p && this.position.distanceToSquared(p) > 12);
      const distance = delta.length(), finalLeg = this.waypoint === this.path.length - 1;
      heading = Math.atan2(delta.x, delta.z);
      const turn = Math.abs(Math.atan2(Math.sin(heading - this.heading), Math.cos(heading - this.heading)));
      const desiredSpeed = Math.min(hurry ? 2.6 : 1.15, finalLeg ? distance * 3.2 : Infinity) * Math.max(.15, Math.cos(Math.min(turn, Math.PI / 2)));
      // Bounded acceleration/deceleration, rather than full-speed bursts between
      // nearly identical path endpoints. Collision still owns every actual step.
      const change = (desiredSpeed > this.speed ? 3.5 : 6) * step;
      this.speed += Math.max(-change, Math.min(change, desiredSpeed - this.speed));
      const travel = Math.min(distance, this.speed * step);
      delta.normalize();
      const desired = this.position.clone().addScaledVector(delta, travel);
      // The visual floor/bed lift must not make him taller than his pathfinder.
      const safe = this.nav.moveDog([this.position.x, 0, this.position.z], [desired.x, 0, desired.z], 0.25, 0.65);
      const moved = Math.hypot(safe[0] - this.position.x, safe[1] - this.position.z);
      this.position.x = safe[0]; this.position.z = safe[1];
      this.locomotionSpeed = step > 0 ? moved / step : 0;
      if (this.running ? this.locomotionSpeed < 1.25 : this.locomotionSpeed > 1.65) this.running = !this.running;
      pose = this.locomotionSpeed > .025 ? (this.running ? 'Gallop' : 'Walk') : 'Idle_2';
      this.blockedFor = moved < travel * .1 ? this.blockedFor + step : 0;
      if (this.blockedFor > .35) { this.goal.set(99, 0, 99); this.blockedFor = 0; }
    } else {
      this.speed = 0; this.running = false;
      if (face) heading = Math.atan2(face.x - this.position.x, face.z - this.position.z);
      if (p && this.mode === 'companion' && this.greet) { this.greet = false; this.until = this.time + 1.18; }
      if (p && this.mode === 'companion' && this.time < this.until) pose = 'Jump_ToIdle';
      else if (p && this.mode === 'companion' && !pause) pose = Math.sin(this.time * 0.7) > 0.4 ? 'Idle' : 'Idle_2';
    }
    const turn = Math.atan2(Math.sin(heading - this.heading), Math.cos(heading - this.heading));
    this.heading += Math.max(-TURN_RATE * step, Math.min(TURN_RATE * step, turn * (1 - Math.exp(-step * 10))));
    const onBed = Math.hypot(this.position.x - DOG_BED.x, this.position.z - DOG_BED.z) < 0.4;
    this.position.y = onBed ? 0.065 : 0.018;
    this.animation = pose;
  }
}
