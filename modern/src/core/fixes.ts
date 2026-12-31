// Deliberate gameplay deviations from the faithful version. Each is a flag keyed by the faithful version's
// original-bug id ("OB-NN") or by a change id ("CH-NN"): see docs/quirks-and-deviations.md.
//
// PORT_RULES has every flag off: the faithful version's behaviour.
// APP_FIXES is what the game uses.

export type DeviationId = `OB-${number}` | `CH-${number}`;
export type Fixes = Readonly<Partial<Record<DeviationId, boolean>>>;

/** Every deviation off: the faithful version's behaviour, original bugs included. */
export const PORT_RULES: Fixes = Object.freeze({});

/** The game's settings. */
export const APP_FIXES: Fixes = Object.freeze({
  'CH-01': true, // of two garments on the same parts the first to go takes its own colours along, and no others
  'CH-02': true, // a kitten or puppy has the spots that it will have when it is grown up
  'CH-03': true, // the tips say nothing about what is not in this version (a password for the screen saver, the help file), and no page at the start is about buying the game
  'CH-05': true, // photos have the scene behind the pets, unless the player wants them without
  'CH-06': true, // pets of other games can come in while only the Adoption Center's own pets are about
  'CH-07': true, // no photo is taken of a pet that cannot be seen
  'CH-08': true, // what is said to the pets can be a whole sentence, and a name may be spelt otherwise
  'CH-12': true, // what is said about a garment suits the pets that are out: a line for dogs or cats, else the one for all
  'CH-13': true, // a pet remembers that it snubbed food, and bats away what it does not like when that comes again too soon
  'CH-14': true, // a cat that learns no tricks is offered a treat: the bar says that some do not
  'CH-15': true, // doubloons and carrots have more than one thing to say
  'CH-16': true, // a naughty pet hides the toys behind the carrying case, once in a long while
  'CH-17': true, // a pirate ship sails past the South Sea island now and then
  'CH-18': true, // told to fetch something, a pet does it, if it feels like it: the original had this ready and never began it
  'CH-19': true, // a cat and a dog greet each other when they first meet: the original had this ready and never began it
  'CH-23': true, // a pet that was praised shows its delight, instead of just standing there for a moment
  'CH-30': true, // the screen saver can begin by itself, after so many minutes without the player
  'CH-34': true, // a pet that was saved by a clock that was ahead goes by the one that is here now
  'OB-460': true, // the desktop behind the pets is put back whole wherever something of the game was drawn on it
  'OB-461': true, // in the screen saver without the wallpaper, what lies at the very back is seen too
  'OB-462': true, // a photo as large as the screen, or larger, is made smaller for the slide show instead of ending it
  'OB-570': true, // a key or a click ends the slide show also right after the mouse was nudged
  'OB-571': true, // a pet in the screen saver looks for another toy when it picks a garment that cannot lie about, instead of ending the game
  'CH-36': true, // a pet keeps a garment that the game does not have, unseen
  'CH-37': true, // on a Desktop that is smaller than it was, and in the Playpen, toys lie where they can be seen
  'CH-40': true, // when a picture is larger than the frame it was chosen for, the game says that it is made to fit
  'OB-08': true, // the warning about a damaged pet file and the one about a missing breed are turned off each for itself
  'OB-242': true, // the family tree says of a mixed ancestor that it is one, instead of naming one of its breeds
  'OB-350': true, // sounds that were silenced while the game was not in front are as loud afterwards as before
  'OB-06': true, // a layer (a wagging tail, ears) does not jump ahead when a pet lines up with something
  'OB-41': true, // tail, ears and face go on moving while a pet glides from one pose to the next
  'OB-182': true, // what only a puppy or only a grown dog has out of place fades in or out as it grows
  'OB-183': true, // parts pulled together are matched by the balls they are about, not by their order in the files
  'OB-14': true, // a mother looks for a bed among the toys that are there: to nest, and to put her newborn to bed
  'OB-15': true, // pets heed a toy that is held out to them, and their liking of the hand counts
  'OB-17': true, // newborns, and mothers with a baby, do not break off to watch things
  'OB-21': true, // a dog that slides down the right wall as a trick faces it, as it does at the left one
  'OB-25': true, // a newborn whose certificate is closed without an answer keeps the name it has
  'OB-24': true, // a pet that cannot take hold of another gives up after a few tries
  'OB-26': true, // a pet that broke off to look at somebody looks back at what it was doing
  'OB-28': true, // two in love look at each other with the movement being about both, not twice about the other
  'OB-29': true, // what a pet kicks out of its way flies on the way the pet goes, also when that is just to the right of away from us
  'OB-30': true, // a pet that marks its territory takes the place of the older of two marks
  'OB-31': true, // a pet looks at the middle of the ledge it goes to, not at some place to the left of it
  'OB-32': true, // a newborn crawls to its mother's belly, not to some ball of hers
  'OB-50': true, // a pet that is quick to understand a toy's name does not try to carry out a movement as a plan
  'OB-51': true, // the Beach Ball rolls the way it goes
  'OB-62': true, // a mother that has her baby in her mouth already does not try to take hold of it again
  'OB-57': true, // a toy's name means that toy, not always a shell
  'OB-34': true, // a cat thrown to the left lands as one thrown to the right
  'OB-35': true, // a happy pet that looks at the player while it is stroked does not look away in the same moment
  'OB-52': true, // the Pirate Flag comes to rest, and flaps with all its might when the wind is strong
  'OB-55': true, // a flower of the first kind shows its first two stages
  'OB-59': true, // a young pet behaves as an adult the more often the older it is
  'OB-66': true, // the snowman's nose sticks in it the way it was put, whichever way that was
  'OB-67': true, // ... also when it was moved since
  'OB-68': true, // a carrot let go of beside the snowman does not look held
  'OB-160': true, // a treasure chest left open stands where it stood when the game starts again
  'OB-170': true, // a pet that takes a big lump of coal out of the bag has a big one
  'OB-171': true, // the toy car keeps its beep when the game starts again
  'OB-173': true, // the pom-pom of the cat dancer swings when the stick is moved
  'OB-174': true, // the lights blink, each at its own pace
  'OB-175': true, // a new light or ornament does not get the color of an old one
  'OB-54': true, // the tortoise has pictures for standing still also when it walks to the right
  'OB-69': true, // dogs dance to the Music Box too: the file with their movements says that it is too old
  'OB-176': true, // each Christmas tree has its own lights and ornaments again when the game starts, and a bare one none
  'OB-177': true, // ... and nothing that is made while the game starts takes the number of a toy that is still to come, which would lose what is kept of that one
  'OB-580': true, // pets learn of a new butterfly, and are glad about it
  'OB-184': true, // a birthday leaves a pet's clothes and figure alone
  'OB-185': true, // ... and its paint
  'OB-220': true, // a clumsy dog runs into the case with its nose, not with some ball of its body
  'OB-223': true, // what a pet learned with somebody who has gone does not mix up its feelings about others
  'OB-270': true, // a pet that makes a mess lets a toy be that it cannot get at
  'OB-280': true, // brothers and sisters know each other, so that they fall in love no more easily than parents and children
  'OB-281': true, // the dog and the cat that live in a far place are the same at each visit, and remember
  'OB-200': true, // "&" in a pet's name is written
  'OB-320': true, // a dog that goes round a toy sniffing stops after a while
  'OB-321': true, // a hop that turns a pet round counts also when it is a little short
  'OB-340': true, // a pet can carry another to the place it chose
  'OB-311': true, // a limb that reaches far out of the window stays straight
  'OB-351': true, // a dog that wants to dig with the case in its way gives up at once
  'OB-48': true, // a message bottle on the South Sea island lies on the beach, at the water
  'OB-178': true, // the shelves of the circus wagon keep what is on them when a pet is adopted or leaves
  'OB-179': true, // ... and a box or Paint Can on them, or in a cupboard, keeps what is in it when the room is left
  'OB-250': true, // the hermit crab and the tortoise stay in the case when their room is left
  'OB-251': true, // the hole that was meant for the Pirate Skull has it
  'OB-252': true, // the window of the Family Room and those of the Kitchen are open or shut each for itself
  'OB-301': true, // what a pet has buried is still there the next time, and the hole as deep as it was
  'OB-391': true, // a cat with cheese waits beside the mouse hole it has chosen, not beside the last one
  'OB-390': true, // what lies in an open hole is dug up, not just taken by whoever comes along
  'OB-490': true, // pets go and look at a snowman when it gets an eye or its nose
  'OB-492': true, // a pet slides over the snow the way it was running
  'OB-370': true, // with three or more pets out, all of them count: who is jealous, and who is in the way
  'OB-254': true, // tidying up puts the toys into the case before the baskets and the Surprise
  'OB-210': true, // in a portrait with her baby the mother keeps her leftmost column
  'OB-211': true, // ... and leaves nothing of herself where she was moved away from
  'OB-60': true, // Restore Original Colors is for the pet that was picked, also when a visitor is about
  'OB-230': true, // each message bottle has all its messages, the last one of its file too
  'OB-231': true, // the tip about the glasses is shown
  'OB-310': true, // the Yarn Ball's thread is there at the left and upper edge too
  'OB-36': true, // a door that opens by itself ends with its open picture
  'OB-520': true, // the case knows a pet that was renamed by its new name
  'OB-411': true, // puppies that are born have dogs' tricks up their sleeve
  'OB-412': true, // Alley Cats and Poodles among a mixed pet's ancestors count like all others
  'OB-540': true, // the pet that was out last comes out again, whoever else was about in a far place
  'OB-493': true, // the Siamese that visits Arabia moves and sounds like one
  'OB-510': true, // the case knows a newborn by the name it was given
  'OB-610': true, // a pet that is to join in a duet gives up when the other has gone on to something else
  'OB-292': true, // in a scene of the player's own, what was drawn around with a line that is not closed is only what is within it
  'OB-293': true, // ... there is a floor also where the line of the horizon does not reach
  'OB-294': true, // ... and a mouse that is at home when the player leaves stays in the game
  'OB-640': true, // nobody comes out of the case while the player is on the way to a far place, and stays behind there
  'OB-641': true, // a spray bottle still sprays when the game was tidied up while its mist was in the air
  'OB-642': true, // a button of the case that was let go of on the way to a far place is up again, and works as before
  'OB-530': true, // a spot does not shift by a pixel depending on what was drawn before
});

export const isOn = (fixes: Fixes, id: DeviationId): boolean => fixes[id] === true;
