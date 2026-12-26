# How the demos work

Each [demo](https://oumua-lang.vercel.app/demos/) is one Oumua program in charge of a simulated world. The program is real, runs on [Oumua Core](#/advanced/core), and can be edited while you watch.

## What a demo is made of

The program never touches the world directly. It asks for what it needs by name, decides, waits a moment and looks again:

```oumua
async function hover() {
    while true {
        let altitude = device.read("altitude")
        device.write("engine", match altitude < 100.0 { true => 0.7, false => 0.2 })
        await sleep(50)
    }
}
```

That loop is the heart of every demo. Swap the simulated world for real sensors and motors, and the program doesn't have to change.

| Demo | What it shows off | Program size | Memory it's given |
|---|---|---|---|
| A living planet | Evolution, from a few simple rules | 20.3 KB | 2 MB |
| Land the rocket | Adapting to whatever happens | 3.8 KB | 32 KB |
| Rover | Remembering, planning and changing its mind | 3.0 KB | 192 KB |
| Satellite | Real physics and patience | 2.1 KB | 32 KB |
| Drone show | Many programs working together | 3.5 KB | 40 KB for each of 48 drones |
| Learning flyers | A program that improves itself | 3.1 KB | 128 KB |
| 3D maze | A game engine from scratch | 5.1 KB | 128 KB |

## A living planet

The program starts with nothing. It makes the ground, blows rain across it, grows food where it's warm and wet, and puts 36 simple swimmers in the sea. After that, nobody decides what happens.

1. **The ground** is 18 waves added together, crossing the planet in random directions. The shore is placed so about 60% is sea.
2. **The rain** follows the wind. Air picks up water over the sea and drops it on land, mostly on mountains, so deserts appear behind them.
3. **A body is ten genes**, all numbers: swimming, hunting, the warmth it likes, size, speed, fur, spikes, eyes, neck and cleverness. Every one has a price. Fur helps in the cold and is too warm in summer. Big eyes see further and cost energy. The picture you see when you zoom in is drawn from those same ten numbers.
4. **A brain is 15 numbers**, and the first creatures get random ones. They say how much food, prey, danger, its own kind, strangers and home pull or push it, and how fast it goes. Nobody tells a creature to run from a hunter. The ones that don't just have fewer children.
5. **Creatures with enough energy have a child**, with the parent's genes and brain changed a little. A child that's too different from its family starts a new kind.

### Fire, villages, trade and war

Clever creatures slowly find better ways to eat and pick up what the others around them know. That gives the planet a few more things that *can* happen:

- Lightning strikes near someone clever, and they may keep the fire. Fire keeps them warm, scares hunters, and can be taught.
- Someone with fire, knowledge and food to spare can start a village. Whoever lives near it shares its food and looks after the plants around it.
- When two villages are close, what happens depends on their brains. If both trust strangers, they trade. If one doesn't and it's hungry, it attacks.

The rules for these are written in the program. Who does them, where, and whether it happens at all is not. We ran 40 planets for 15 minutes of their time:

| What happened | On how many of 40 |
|---|---|
| Life walked onto land | 39 |
| Hunters appeared | 35 |
| A whole kind learned to run from hunters | 34 |
| Someone kept fire | 40 |
| A village was built | 35 |
| Villages traded | 17 |
| Villages fought | 14 |
| A whole kind learned to stay together | 2 |

Then we ran 20 where children are exactly like their parents. None of it ever happened.

### Your part

You can throw a rock, strike lightning, raise a volcano, spread a sickness, split the land in two, or make a creature of your own and see if it lasts. The family tree traces anyone back to the first swimmer. A shared link starts the same planet from year 0, so a friend can see what happens when they change something else.

If everything dies, the planet stays quiet for a while, and then life starts again.

It's a toy, not a scientific model. Real evolution takes millions of years and has a lot more going on.

## Land the rocket

A rocket falls at 90 metres a second, and it doesn't know what kind of day it's having. It could be stormy. It could be the Moon. An engine could fail halfway down. You can change the conditions while it flies.

20 times a second, the program reads what's going on and makes a new plan:

1. **What's it like out here?** It reads the gravity, the air, and the wind's speed and direction. From those it works out how hard the wind is pushing.
2. **What can the rocket do right now?** It compares the push it feels with the power it asked for. If an engine fails, it notices, and it kept some power back for exactly that.
3. **When do I brake?** `safeSpeed` works out the fastest it can fall and still stop in time, with this gravity, this weight and these engines.
4. **Which way do I lean?** Towards the pad and into the wind. If the pad is on a ship, it follows the ship.
5. **Is it safe to touch down?** It waits just above the pad until it's steady, then lands.

| It reads | So it can |
|---|---|
| Height, falling speed, weight, gravity | Brake at the right moment |
| Wind speed, wind direction, air | Lean into the wind by the right amount |
| Distance off course, sideways speed, tilt, spin | Steer to the pad and stand up straight |
| Engines working, engine power, push it feels | Deal with an engine that fails |
| Pad speed | Land on something that moves |
| Fuel | Know when it can't wait any longer |

Each rule is a small function that reads almost like the sentence describing it. We flew it on 3,000 random days, half of them with an engine failure, and it landed safely 2,991 times. The version before this one, which only looked at the rocket and not the weather, managed 2,504.

It can still be beaten. Try strong wind, thick air and very weak gravity together: the wind pushes harder than the rocket can lean.

## Rover

The rover has to reach a beacon across ground nobody has mapped. Its scanner sees 5 metres.

1. **It remembers.** Every rock goes into a `Set`, which never holds the same rock twice.
2. **It plans.** Starting from the beacon, it spreads outwards square by square until it reaches the rover, then follows that trail back. Squares it hasn't seen count as open.
3. **It changes its mind.** When a new rock blocks the route, it plans again from where it is.
4. **It drives.** It turns to face the next square, then steers with the difference between its left and right wheels.

In testing it changed its plan 9 times among boulders, 21 times in the canyons and 62 times in the maze, and reached the beacon each time.

## Satellite

A satellite 600 km up has to get to 2,400 km and stay there. In orbit you can't point up and push: going faster is what takes you higher.

1. **First push.** About a minute of engine stretches its circle into an oval that just touches the new height.
2. **Coast.** Engines off for nearly an hour of simulated time.
3. **Second push.** At the top it would fall back, so it speeds up again to make a bigger circle.
4. **Hold.** Every 5 seconds it corrects its height and speed with tiny pushes.

The right speeds come from one formula, a single line in `orbitSpeed`. `await sleep(600000)` waits ten minutes, and the plan still reads from top to bottom like a checklist. It held its orbit for 90 minutes in all three kinds of space weather.

## Drone show

Every drone runs its own copy of the program. Each one only knows its own position, its closest neighbour and what it hears on the radio.

1. **Finding its place.** Each drone uses its number to work out where it belongs in the shape.
2. **Getting there.** It pushes towards that spot, slows down on the way, and pushes away from the closest drone.
3. **Following a leader.** The leader says its number and the current shape about five times a second.
4. **Replacing the leader.** If the radio goes quiet for about a second, the lowest number steps up. Higher numbers wait slightly longer, so only one does.

The 48 programs can't touch each other's memory. Sending messages is the only way to share anything. In testing, three leaders in a row were knocked out and replaced. Drones do pass very close to each other during fast shape changes, so real ones would need better spacing.

## Learning flyers

Forty small space rocks have to get through moving gaps, and nobody tells them how.

1. **Random brains.** Each rock gets a tiny neural network of 30 random numbers. It takes in its height, its climb, the distance to the next gap and the gap's height, and answers one question: flap or not?
2. **A round.** They all fly until every one has hit something. The further a rock got, the better its score.
3. **The next generation.** The best five stay as they are. Most of the rest are mixes of two good brains with a few small random changes, and four are brand new.

The network, the scoring and the breeding are all written in Oumua, with no library. It doesn't use an AI service. Over 12 test runs, it took between 12 and 43 rounds before one could clear 30 gaps in a row.

## 3D maze

The screen only knows how to draw one thin column at a time. The program does the rest, 30 times a second.

1. **Send out a ray.** For each of the 160 columns, it follows a straight line from your eyes until it meets a wall.
2. **Work out the height.** A wall twice as far away looks half as tall.
3. **Work out the light.** Far walls are darker, and walls facing one way are darker than the other, which makes corners show.
4. **Add the crystals.** They're drawn in columns too, and only where no wall is closer.

On our test computer, Core drew each picture in about a third of a millisecond.

## What's real and what isn't

- **Real:** the programs, the compiler, and Core running them.
- **Simulated:** the rocket, rover, satellite and drones. The physics is simplified, and the rocket is a toy, not a model of a real one.
- **Not tried yet:** a physical board. Core compiles for small ARM and RISC-V chips, but hasn't run on one.

## Make your own

Write a program with `device.read` and `device.write` in the [Playground](https://oumua-lang.vercel.app/playground/), where every sensor gets a slider. The lesson [Read sensors and move things](/learn/#/core-03-sensors-and-motors) starts from zero. When it works, [put it in your project](#/advanced/core).
