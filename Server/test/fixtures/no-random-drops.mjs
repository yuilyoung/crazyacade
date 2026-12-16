// Used only by the browser inventory harness. Prevents random drops so the
// opposing bot follows a repeatable Festival route. No clocks, inputs, or
// player state are injected, and the live server never loads this fixture.
Math.random = () => 0.99;
