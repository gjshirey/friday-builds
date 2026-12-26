export interface ThemeIdea {
  title: string;
  pitch: string;
}

export const THEME_IDEAS: readonly ThemeIdea[] = [
  { title: 'Everything Is Flammable', pitch: 'Fire spreads fast—use it as a tool, a weapon, or a ticking hazard.' },
  { title: 'One Button, Ten Uses', pitch: 'Every action in the game comes from timing, holding, or tapping a single input.' },
  { title: 'You Are The Map', pitch: 'Instead of exploring a level, you shift, rotate, or reshape the world itself.' },
  { title: 'Unreliable Controls', pitch: 'Your gear glitches, overheats, or swaps bindings at the worst possible moment.' },
  { title: 'Two Players, One Body', pitch: 'Split movement, aim, or abilities across awkward shared control.' },
  { title: 'Smaller Every Second', pitch: 'Your arena, health, vehicle, or character is constantly shrinking.' },
  { title: 'Friendly Fire Is Mandatory', pitch: 'Helping your teammates requires hitting, launching, or sabotaging them first.' },
  { title: 'Don’t Wake The Boss', pitch: 'Stealth, sound, and clumsy physics around a sleeping giant.' },
  { title: 'Gravity Is Optional', pitch: 'Flip it, sell it, or turn it off altogether to cross impossible spaces.' },
  { title: 'Built Out Of Scrap', pitch: 'Bolted-together contraptions that fall apart piece by piece as you play.' },
  { title: 'Too Many Cooks', pitch: 'Chaotic multitasking where every station demands attention at once.' },
  { title: 'Wrong Tool For The Job', pitch: 'Solve everyday problems with wildly inappropriate equipment.' },
  { title: 'Light Is Ammo', pitch: 'Every shot makes the room darker—spend your visibility wisely.' },
  { title: 'No Brakes', pitch: 'You can never stop moving; survive by steering, drifting, and bouncing.' },
  { title: 'Borrowed Time', pitch: 'Every power-up comes with a debt you have to pay back seconds later.' },
  { title: 'The Floor Is Listening', pitch: 'Footsteps, impacts, and vibrations reveal everything underneath.' },
  { title: 'Tiny Giant', pitch: 'Play as something minuscule with absurdly oversized strength or reach.' },
  { title: 'Out Of Bounds', pitch: 'The intended play area is a trap—the real game lives outside the walls.' },
  { title: 'Chain Reaction', pitch: 'Trigger one small action and watch the entire board cascade.' },
  { title: 'One Room, Ten Seconds', pitch: 'A tiny space that reinvents itself on a frantic 10-second loop.' },
  { title: 'Pocket-Sized Apocalypse', pitch: 'World-ending disaster happening at tabletop or backyard scale.' },
  { title: 'Silent Alarm', pitch: 'Everything looks calm on the surface while chaos unfolds behind the scenes.' },
  { title: 'Rewind To Survive', pitch: 'Undo your own mistakes—or weaponize your past self’s ghost.' },
  { title: 'Fragile Cargo', pitch: 'Deliver something absurdly delicate across a wildly hostile route.' },
  { title: 'Double Agent', pitch: 'Help both sides win without either side realizing you’re playing them.' },
  { title: 'Sidekick Simulator', pitch: 'The hero is reckless—keep them alive while they take all the credit.' },
  { title: 'Low Battery', pitch: '5% left and every system competes for the last drops of power.' },
  { title: 'Reverse Dungeon', pitch: 'Reset traps, restock chests, and clean up before the next adventurer arrives.' },
  { title: 'Zero Friction', pitch: 'Everything slides forever; momentum is your only friend and worst enemy.' },
  { title: 'Stuck Together', pitch: 'Tethered by rope, magnet, or curse—nobody goes anywhere alone.' },
  { title: 'Speed Is Health', pitch: 'Slow down and you fade out; stay fast to stay alive.' },
  { title: 'Signal Lost', pitch: 'Navigate, communicate, or command through static and delayed transmissions.' },
  { title: 'Midnight Express', pitch: 'A high-speed journey where every car hides a different mini-problem.' },
  { title: 'The Last Spare Part', pitch: 'Only one working component left—keep swapping it between machines.' },
  { title: 'Uninvited Guest', pitch: 'Crash an event where everyone else has strict rules and you have none.' },
  { title: 'Overclocked', pitch: 'Push machines beyond safe limits for huge speed—until they melt down.' },
  { title: 'Echo Chamber', pitch: 'Every sound or action repeats a beat later and collides with the present.' },
  { title: 'Keep The Fire Lit', pitch: 'Feed the central spark against weather, darkness, and dwindling fuel.' },
  { title: 'Shared Inventory', pitch: 'Everyone pulls from the same chaotic backpack at the same time.' },
  { title: 'Broken Elevator', pitch: 'Every floor is a surprise and the cables are barely holding.' },
  { title: 'Ghost Shift', pitch: 'Work the lonely 3 AM shift when the building stops obeying normal rules.' },
  { title: 'No Walking Allowed', pitch: 'Move strictly via recoil, grappling hooks, explosions, or throwing yourself.' },
  { title: 'Hidden In Plain Sight', pitch: 'Blend into a crowd of NPCs while hunting—or running from—friends.' },
  { title: 'Paper Thin', pitch: 'Fold, tear, or slip through cracks in a flat, tactile world.' },
  { title: 'Sabotage Express', pitch: 'Keep your own rickety machine running while discreetly breaking everyone else’s.' },
];

export function rollRandomTheme(excludeTitle?: string): ThemeIdea {
  const normalized = excludeTitle?.trim().toLowerCase();
  const pool = normalized
    ? THEME_IDEAS.filter((idea) => idea.title.toLowerCase() !== normalized)
    : THEME_IDEAS;
  return pool[Math.floor(Math.random() * pool.length)] ?? THEME_IDEAS[0];
}
