// The HUD's bindings: which panels show follows the flow's changes; the yardage card, wind
// dial, club card, swing panel and key line are read from the session each step (the HUD
// writes to the page only what changed); banners and sounds come from the session's events.
import type { Sound } from '../audio/sound';
import type { FlowState } from '../game/flow';
import { holeLength } from '../game/holes';
import { scoreCard } from '../game/scoring';
import type { Session } from '../game/session';
import { hintState, keyHints } from '../ui/hints';
import type { Hud } from '../ui/hud';
import { createUnplayable, type UnplayableUi } from '../ui/unplayable';

export interface HudView {
  /** This step's readings. */
  update(): void;
  /** The unplayable button and its options (the unplayable action toggles them). */
  unplayable: UnplayableUi;
}

export function bindHud(hud: Hud, session: Session): HudView {
  session.flow.on((to: FlowState, from: FlowState) => {
    // the state on the page, for checks
    document.body.dataset.state = to;
    if (from === `replay`) hud.replaying(false);
    switch (to) {
      case `flyover`:
        hud.scorecard(false);
        hud.title(false);
        hud.holeLoading(null);
        hud.show(true);
        break;
      case `replay`:
        hud.scorecard(false);
        hud.show(false);
        hud.replaying(true);
        break;
      case `card`:
      case `finished`:
        hud.show(true);
        hud.scorecard(true, scoreCard(session.holes, session.scores), session.holeIndex);
        break;
      case `loading`:
        hud.scorecard(false);
        hud.show(false);
        hud.banner(``, 0);
        break;
    }
  });
  document.body.dataset.state = session.state;
  session.on(e => {
    if (e.type === `banner`) hud.banner(e.text, e.seconds);
    // a club change shows at once, not at the next step
    if (e.type === `club`) hud.setClub(session.club);
  });
  // the unplayable button (U, then 1 to 4): shown while the session offers relief
  const unplayable = createUnplayable(i => session.takeRelief(i));
  hud.setDifficulty(session.difficulty);
  hud.courseFacts(
    session.holes.length,
    session.holes.reduce((sum, h) => sum + h.par, 0),
    session.holes.reduce((sum, h) => sum + holeLength(h), 0),
  );

  return {
    unplayable,
    update() {
      unplayable.show(session.unplayable);
      if (!session.ball) return;
      const s = session,
        aiming = s.aiming,
        putting = s.putting;
      hud.setClub(s.club);
      hud.setInfo({ hole: s.hole.number, holes: s.holes.length, par: s.hole.par, stroke: s.stroke, dist: s.distToPin(), lie: s.lie, plays: s.playsAsToPin() });
      // the view button: on the green, at address
      hud.setView(aiming && putting, s.topDown);
      hud.setKeys(keyHints(hintState(s.state), putting, !!s.putt?.oneStep));
      hud.setSwing(s.meter, {
        flow: s.state,
        carry: aiming ? s.preview!.view.carry : null,
        feel: s.feel,
        putting,
        holding: s.holding,
        putt: s.putt,
        nearBall: s.nearBall,
      });
      const windFrom = Math.atan2(s.wind.x, -s.wind.z);
      hud.setWind(windFrom - s.yaw, Math.hypot(s.wind.x, s.wind.z) * 3.6);
    },
  };
}

/** The session's sounds: each event plays one; the wind and the birds each step. */
export function bindSounds(session: Session, sound: Sound): () => void {
  session.on(e => {
    if (e.type === `strike`) sound.strike(e.power, e.putter);
    else if (e.type === `cup`) sound.cup();
    else if (e.type === `splash`) sound.splash();
    else if (e.type === `tree`) sound.tree(e.part, e.speed);
    else if (e.type === `land`) sound.land(e.surface, e.speed);
    else if (e.type === `lipout`) sound.lipout(e.speed);
    // the flagstick or a bunker's lip: a knock, as a trunk's
    else if (e.type === `hit`) sound.tree(`trunk`, e.speed);
    else if (e.type === `footstep`) sound.footstep(e.surface);
  });
  return () => sound.update(session.wind);
}
