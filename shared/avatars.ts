// Vorauswählbare Spielerbilder: Name des Fluent Emoji → Bezeichnung für Screenreader.
// Nach einer Änderung hier `node scripts/avatars.ts` ausführen, das holt die passenden Zeichnungen.
export const AVATARS: Record<string, string> = {
  'dog-face': 'Hund', 'cat-face': 'Katze', fox: 'Fuchs', lion: 'Löwe', 'tiger-face': 'Tiger', bear: 'Bär',
  panda: 'Panda', koala: 'Koala', 'rabbit-face': 'Hase', 'mouse-face': 'Maus', hamster: 'Hamster', 'pig-face': 'Schwein',
  'cow-face': 'Kuh', frog: 'Frosch', 'monkey-face': 'Affe', wolf: 'Wolf', raccoon: 'Waschbär', 'horse-face': 'Pferd',
  unicorn: 'Einhorn', hedgehog: 'Igel', sloth: 'Faultier', otter: 'Otter', penguin: 'Pinguin', 'hatching-chick': 'Küken',
  owl: 'Eule', duck: 'Ente', flamingo: 'Flamingo', parrot: 'Papagei', turtle: 'Schildkröte', crocodile: 'Krokodil',
  't-rex': 'T-Rex', sauropod: 'Dinosaurier', octopus: 'Oktopus', crab: 'Krabbe', dolphin: 'Delfin', 'spouting-whale': 'Wal',
  shark: 'Hai', snail: 'Schnecke', honeybee: 'Biene', butterfly: 'Schmetterling', 'lady-beetle': 'Marienkäfer', elephant: 'Elefant',
  giraffe: 'Giraffe', llama: 'Lama',

  boy: 'Junge', girl: 'Mädchen', man: 'Mann', woman: 'Frau', 'old-man': 'Alter Mann', 'old-woman': 'Alte Frau',
  'person-beard': 'Mensch mit Bart', 'woman-curly-hair': 'Frau mit Locken', 'man-curly-hair': 'Mann mit Locken',
  'woman-red-hair': 'Frau mit roten Haaren', 'man-red-hair': 'Mann mit roten Haaren', 'woman-blonde-hair': 'Blonde Frau',
  'man-bald': 'Mann mit Glatze', 'woman-with-headscarf': 'Frau mit Kopftuch', 'person-wearing-turban': 'Mensch mit Turban',
  'person-with-crown': 'Mensch mit Krone', princess: 'Prinzessin', prince: 'Prinz', astronaut: 'Astronaut', detective: 'Detektiv',
  ninja: 'Ninja', 'woman-superhero': 'Superheldin', 'man-superhero': 'Superheld', 'person-supervillain': 'Superschurke',
  'man-mage': 'Zauberer', 'woman-mage': 'Zauberin', 'woman-fairy': 'Fee', 'person-elf': 'Elf', 'woman-merpeople': 'Meerjungfrau',
  'person-vampire': 'Vampir', 'person-zombie': 'Zombie', 'person-genie': 'Flaschengeist', 'santa-claus': 'Weihnachtsmann',
  'woman-cook': 'Köchin', 'man-cook': 'Koch', 'woman-singer': 'Sängerin', 'man-singer': 'Sänger', 'woman-pilot': 'Pilotin',
  'man-firefighter': 'Feuerwehrmann', 'woman-scientist': 'Forscherin', 'man-artist': 'Künstler', 'woman-police-officer': 'Polizistin',

  'smiling-face-with-sunglasses': 'Cool', 'nerd-face': 'Nerd', 'star-struck': 'Begeistert', 'partying-face': 'Partylaune',
  'cowboy-hat-face': 'Cowboy', 'face-with-monocle': 'Monokel', 'zany-face': 'Verrückt', 'smiling-face-with-halo': 'Heiligenschein',
  'exploding-head': 'Kopf explodiert', robot: 'Roboter', alien: 'Alien', 'alien-monster': 'Pixelmonster', ghost: 'Geist',
  'clown-face': 'Clown', skull: 'Totenkopf', 'jack-o-lantern': 'Kürbis', snowman: 'Schneemann', 'dragon-face': 'Drache',
  ogre: 'Oger', 'pile-of-poo': 'Kackhaufen',

  pizza: 'Pizza', hamburger: 'Burger', doughnut: 'Donut', avocado: 'Avocado', watermelon: 'Melone', pineapple: 'Ananas',
  strawberry: 'Erdbeere', cupcake: 'Cupcake', cactus: 'Kaktus', mushroom: 'Pilz', sunflower: 'Sonnenblume', rocket: 'Rakete',
  'soccer-ball': 'Fußball', guitar: 'Gitarre', 'video-game': 'Gamepad', rainbow: 'Regenbogen', fire: 'Feuer',
};

export const AVATAR_KEYS = Object.keys(AVATARS);
export const randomAvatar = () => AVATAR_KEYS[Math.floor(Math.random() * AVATAR_KEYS.length)]!;
/** Eigene Bilder kommen fertig verkleinert vom Handy. */
export const MAX_AVATAR_BYTES = 60_000;
