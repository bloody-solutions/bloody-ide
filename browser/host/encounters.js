// Each clip is an independent performance. Interleave the four special
// encounters so visitors can discover them without exhausting every line.
const visits = [
  ["visitor", "Back so soon, little mortal?"],
  ["code", "Your code runs... but can you?"],
  ["dare", "Click again, blood bag. I fucking dare you."],
  ["closer", "Come closer. I don't bite twice."],
  ["taste", "Just a taste."],
  ["breathing", "Who's that breathing behind you?"],
  ["gate", "I left the gate open for you."],
  ["beating", "Listen. It's still beating."],
  ["hungry", "Shit. You've gone and made me hungry."],
  ["shadow", "Your shadow arrived before you did."],
  ["walls", "Shh. The walls are hungry."],
  ["mirrors", "No mirrors. House rules."],
  ["bell", "That bell only tolls for the living."],
  ["inside", "Oh, darling. You're already inside."],
  ["running", "Still running? So is your blood."],
  ["breakpoint", "A breakpoint. How thoughtful."],
  ["something", "You've got a little something... there."],
  ["loop", "Your loop has no end. Neither do I."],
  ["clusterfuck", "What a glorious little clusterfuck."],
  ["tests", "All tests passed. Except mine."],
  ["save", "Save your work. I'll take the rest."],
  ["typing", "I can hear the panic in your typing."],
  ["bug", "One little bug. Shall I squash it?"],
  ["called", "You called. I returned."],
  ["miss", "Did you miss me, or the danger?"],
  ["mouth", "Hell of a mouth on you. May I keep it?"],
  ["waiting", "You kept me waiting."],
  ["last-bite", "I saved the last bite for you."],
  ["signature", "I've been practising your signature."],
  ["warm", "Still warm. How lovely."],
  ["pulse", "Your pulse gives you away."],
  ["sleep", "You look tired. I never sleep."],
  ["once", "Once more, and I'll know your name."],
  ["stay", "Close the window. I'll stay."],
  ["blood-bag", "Hold still, blood bag."],
  ["favourite", "My favourite blood bag has a pulse."],
  ["type", "Oh, don't pout. You're my type."],
  ["run", "Run, little blood bag. I like it warm."],
];
const protests = [
  ["bats", "Those bats were mine!"],
  ["little-shit", "You little shit. I liked that one."],
  ["name", "That one had a name."],
  ["brave", "How brave. It weighed an ounce."],
  ["hands-off", "Hands off my fucking bats."],
  ["missed", "You missed one. Look up."],
  ["stain", "Another little stain on the moon."],
  ["scent", "They know your scent now."],
  ["raised", "I raised that one myself."],
  ["prick", "That was my favourite, you prick."],
  ["start", "Go on. Give them a head start."],
  ["hunter", "My turn, little hunter."],
  ["pup", "Oh, fuck off. He was only a pup."],
];

export function encounters() {
  let first = true, visit = 0, protest = 0;
  return (provoked) => {
    if (first) {
      first = false;
      return ['laugh', ''];
    }
    if (provoked) return protests[protest++ % protests.length];
    return visits[visit++ % visits.length];
  };
}
