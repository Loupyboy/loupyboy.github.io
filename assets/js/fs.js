/* =====================================================================
   LoupyOS — virtual file system
   ---------------------------------------------------------------------
   Every page of the site is a node in this tree. To add a page, add a
   node: the menu, the routing (#/dir/file), the shell commands (ls, cd,
   type) and the keyboard navigation all pick it up automatically.

   Node fields
     id        url-safe id, unique among its siblings (used in #/hash)
     name      label shown in listings, { en, fr } or a plain string
     ext       DIR | TXT | LNK | EXE (shown at the end of the dotted line)
     intro     DIR only: text shown in the bracket box when opened
     body      file content (HTML string), { en, fr }
     href      LNK only: where the link goes
     view      optional special layout ("about" shows the portrait)
     children  DIR only: array of nodes

   Lines marked "EDIT ME" are draft copy written from the old site —
   replace them with your own words whenever you like.
   ===================================================================== */

window.LOUPY_FS = {
  id: "",
  name: "C:",
  ext: "DIR",
  children: [
    /* ------------------------------------------------------------- */
    {
      id: "about",
      name: { en: "ABOUT ME", fr: "À PROPOS" },
      ext: "DIR",
      view: "about",
      intro: {
        en: "Hi! I'm Loup Dauty,\nbetter known as Loupyboy around the web.\nI work as a freelance generalist & indy developer,\nspecialized in games & graphic/audio design.",
        fr: "Salut ! Moi c'est Loup Dauty,\nplus connu sous le nom de Loupyboy sur le web.\nJe suis freelance généraliste & développeur indé,\nspécialisé dans le jeu vidéo & le design graphique/sonore."
      },
      children: [
        {
          id: "whoami",
          name: "WHOAMI",
          ext: "TXT",
          body: {
            en: `<p>I'm Loup Dauty, mostly known as <b>Loupyboy</b> or <b>Kami Sensei</b> on the web. I've been creating interactive media since 2010.</p>
<p>I make music, video, websites, games, artworks... I create things. Be it with friends or alone (but mostly with friends).</p>
<p>Being a generalist means I can take a project from a rough idea to something you can play, listen to, watch or click on, and keep every piece of it consistent along the way.</p>`,
            fr: `<p>Je suis Loup Dauty, surtout connu sous les noms de <b>Loupyboy</b> ou <b>Kami Sensei</b> sur le web. Je crée des médias interactifs depuis 2010.</p>
<p>Je fais de la musique, de la vidéo, des sites web, des jeux, des illustrations... je crée des choses. Seul ou avec des amis (mais surtout avec des amis).</p>
<p>Être généraliste, c'est pouvoir emmener un projet d'une idée brute jusqu'à quelque chose qu'on peut jouer, écouter, regarder ou cliquer, en gardant chaque morceau cohérent en chemin.</p>`
          }
        },
        {
          id: "process",
          name: { en: "HOW I WORK", fr: "MA MÉTHODE" },
          ext: "TXT",
          body: {
            /* EDIT ME: draft description of your creative process */
            en: `<p>How I come up with things, step by step:</p>
<ol>
<li><b>Listen.</b> We talk about what you want people to feel, not only what you want to get made.</li>
<li><b>Collect.</b> References, moodboards, sounds, old sketches. Anything that points in the right direction.</li>
<li><b>Prototype fast.</b> A rough version early, whether it's a playable scene, a demo track or a page mockup, so we react to something real.</li>
<li><b>Iterate.</b> Small loops of feedback and polish until it clicks.</li>
<li><b>Ship.</b> Clean files, documented, ready to use or to build upon.</li>
</ol>
<p>This very site started as a mockup in Unity before becoming the page you're reading.</p>`,
            fr: `<p>Comment je trouve mes idées, étape par étape :</p>
<ol>
<li><b>Écouter.</b> On parle de ce que vous voulez faire ressentir, pas seulement de ce que vous voulez obtenir.</li>
<li><b>Rassembler.</b> Références, moodboards, sons, vieux croquis. Tout ce qui pointe dans la bonne direction.</li>
<li><b>Prototyper vite.</b> Une version brute tôt, que ce soit une scène jouable, une démo musicale ou une maquette de page, pour réagir à du concret.</li>
<li><b>Itérer.</b> De petites boucles de retours et de finitions, jusqu'à ce que ça fonctionne.</li>
<li><b>Livrer.</b> Des fichiers propres, documentés, prêts à l'emploi ou à être repris.</li>
</ol>
<p>Ce site lui-même a commencé comme une maquette sous Unity avant de devenir la page que vous lisez.</p>`
          }
        }
      ]
    },

    /* ------------------------------------------------------------- */
    {
      id: "history",
      name: { en: "HISTORY & PROD", fr: "HISTO & PROD" },
      ext: "DIR",
      intro: {
        en: "Making things on the internet since 2010.\nWebsites, labels and studios I've run over the years.",
        fr: "Je fabrique des choses sur internet depuis 2010.\nSites, labels et studios que j'ai menés au fil des années."
      },
      children: [
        {
          id: "timeline",
          name: { en: "TIMELINE", fr: "CHRONO" },
          ext: "TXT",
          body: {
            /* EDIT ME: add dates and milestones */
            en: `<ul class="tl">
<li><b>2010</b> First steps in interactive media, and the first Loupyboysite.</li>
<li><b>....</b> Loupystudio-software: games, tools and interactive content.</li>
<li><b>....</b> RPST財閥 (Rupisuta Zaibatsu): the collective website, built by me.</li>
<li><b>....</b> Kami Sensei: music releases on Bandcamp and SoundCloud.</li>
<li><b>Today</b> Freelance generalist, open to new projects.</li>
</ul>`,
            fr: `<ul class="tl">
<li><b>2010</b> Premiers pas dans les médias interactifs, et le premier Loupyboysite.</li>
<li><b>....</b> Loupystudio-software : jeux, outils et contenus interactifs.</li>
<li><b>....</b> RPST財閥 (Rupisuta Zaibatsu) : le site du collectif, conçu par moi.</li>
<li><b>....</b> Kami Sensei : sorties musicales sur Bandcamp et SoundCloud.</li>
<li><b>Aujourd'hui</b> Freelance généraliste, ouvert aux nouveaux projets.</li>
</ul>`
          }
        },
        { id: "loupyboysite", name: "LOUPYBOYSITE", ext: "LNK", href: "https://loupyboysite.blog4ever.com",
          body: { en: "My first website, still online.", fr: "Mon tout premier site, toujours en ligne." } },
        { id: "nandayanime", name: "NANDAYANIME", ext: "LNK", href: "https://nandayanime.blog4ever.com",
          body: { en: "An anime-themed website I ran.", fr: "Un site sur l'animation japonaise que j'ai tenu." } },
        { id: "rpst", name: "RPST ZAIBATSU", ext: "LNK", href: "https://rupisutazaibatsu.github.io",
          body: { en: "RPST財閥 — a website I designed and built.", fr: "RPST財閥 — un site que j'ai conçu et développé." } },
        { id: "loupystudio", name: "LOUPYSTUDIO", ext: "LNK", href: "https://loupystudio-software.github.io",
          body: { en: "Loupystudio-software, home of my games and tools.", fr: "Loupystudio-software, la maison de mes jeux et outils." } }
      ]
    },

    /* ------------------------------------------------------------- */
    {
      id: "skills",
      name: { en: "SKILLS & RES", fr: "COMPÉTENCES" },
      ext: "DIR",
      intro: {
        en: "What I make, and what I make it with.\nPick a file to read more.",
        fr: "Ce que je fabrique, et avec quoi.\nChoisissez un fichier pour en savoir plus."
      },
      children: [
        {
          id: "games", name: { en: "GAMES", fr: "JEUX" }, ext: "TXT",
          body: {
            en: `<p>I design levels after levels, maps after maps, lines of code after lines of code, models after models to make neat little (or big) games.</p><p class="tools">TOOLS: Unity (mostly), C#</p><p>See them on <a href="https://loupystudio-software.itch.io/" target="_blank" rel="noopener">itch.io</a>.</p>`,
            fr: `<p>Je conçois niveau après niveau, carte après carte, ligne de code après ligne de code, modèle après modèle, pour faire de chouettes petits (ou grands) jeux.</p><p class="tools">OUTILS : Unity (surtout), C#</p><p>À voir sur <a href="https://loupystudio-software.itch.io/" target="_blank" rel="noopener">itch.io</a>.</p>`
          }
        },
        {
          id: "music", name: { en: "MUSIC", fr: "MUSIQUE" }, ext: "TXT",
          body: {
            en: `<p>I compose, arrange and perform most of my tracks by myself, from soundtracks to standalone releases.</p><p class="tools">TOOLS: Ableton Live, Maschine, a ton of VSTs and custom samples</p><p>Listen on <a href="https://kamisensei.bandcamp.com/" target="_blank" rel="noopener">Bandcamp</a> or <a href="https://soundcloud.com/kamisensei" target="_blank" rel="noopener">SoundCloud</a>.</p>`,
            fr: `<p>Je compose, arrange et interprète la plupart de mes morceaux moi-même, de la bande-son aux sorties indépendantes.</p><p class="tools">OUTILS : Ableton Live, Maschine, une tonne de VST et de samples maison</p><p>À écouter sur <a href="https://kamisensei.bandcamp.com/" target="_blank" rel="noopener">Bandcamp</a> ou <a href="https://soundcloud.com/kamisensei" target="_blank" rel="noopener">SoundCloud</a>.</p>`
          }
        },
        {
          id: "graphic", name: { en: "GRAPHIC DESIGN", fr: "GRAPHISME" }, ext: "TXT",
          body: {
            en: `<p>Artworks, logos, album covers, interfaces. Sometimes I just want to chill and doodle on a piece of paper; sometimes it's a full visual identity.</p><p class="tools">TOOLS: Clip Studio Paint EX, Paint.NET, a UGEE tablet</p><p>Gallery on <a href="https://www.deviantart.com/loupyboy" target="_blank" rel="noopener">DeviantArt</a>, <a href="https://www.pixiv.net/member.php?id=17161632" target="_blank" rel="noopener">Pixiv</a> and my <a href="https://discord.gg/zCdXX9B" target="_blank" rel="noopener">Discord</a>.</p>`,
            fr: `<p>Illustrations, logos, pochettes d'albums, interfaces. Parfois je veux juste me détendre et griffonner sur un bout de papier ; parfois c'est une identité visuelle complète.</p><p class="tools">OUTILS : Clip Studio Paint EX, Paint.NET, une tablette UGEE</p><p>Galerie sur <a href="https://www.deviantart.com/loupyboy" target="_blank" rel="noopener">DeviantArt</a>, <a href="https://www.pixiv.net/member.php?id=17161632" target="_blank" rel="noopener">Pixiv</a> et mon <a href="https://discord.gg/zCdXX9B" target="_blank" rel="noopener">Discord</a>.</p>`
          }
        },
        {
          id: "stories", name: { en: "STORIES", fr: "HISTOIRES" }, ext: "TXT",
          body: {
            en: `<p>I like to write stories. Big stories, small stories. Almost always for games. Try <a href="https://loupystudio-software.itch.io/tenkuu-no-tou" target="_blank" rel="noopener">Tenkuu no Tou</a> to see what they can sound like.</p><p class="tools">TOOLS: Articy:Draft, pen & paper, LibreOffice, and my mind I guess</p>`,
            fr: `<p>J'aime écrire des histoires. Des grandes, des petites. Presque toujours pour des jeux. Essayez <a href="https://loupystudio-software.itch.io/tenkuu-no-tou" target="_blank" rel="noopener">Tenkuu no Tou</a> pour voir à quoi elles ressemblent.</p><p class="tools">OUTILS : Articy:Draft, papier & crayon, LibreOffice, et ma tête je suppose</p>`
          }
        },
        {
          id: "web", name: { en: "WEB DESIGN", fr: "WEB DESIGN" }, ext: "TXT",
          body: {
            en: `<p>How would we showcase the things we create without a good old website? I make those too, like the one you're on.</p><p class="tools">TOOLS: HTML5, CSS, JavaScript, some PHP</p><p>Example: <a href="https://rupisutazaibatsu.github.io/" target="_blank" rel="noopener">RPST財閥</a>.</p>`,
            fr: `<p>Comment montrer ce qu'on crée sans un bon vieux site web ? J'en fais aussi, comme celui sur lequel vous êtes.</p><p class="tools">OUTILS : HTML5, CSS, JavaScript, un peu de PHP</p><p>Exemple : <a href="https://rupisutazaibatsu.github.io/" target="_blank" rel="noopener">RPST財閥</a>.</p>`
          }
        },
        {
          id: "3d", name: { en: "3D & VR", fr: "3D & VR" }, ext: "TXT",
          body: {
            en: `<p>Two-dimensional content is good, but 3D's simply better! 3D assets, environments and virtual reality content.</p><p class="tools">TOOLS: SketchUp, Unity</p><p>Models on <a href="https://sketchfab.com/loupyboy" target="_blank" rel="noopener">Sketchfab</a>.</p>`,
            fr: `<p>Le contenu en deux dimensions c'est bien, mais la 3D c'est mieux ! Assets 3D, environnements et contenus de réalité virtuelle.</p><p class="tools">OUTILS : SketchUp, Unity</p><p>Modèles sur <a href="https://sketchfab.com/loupyboy" target="_blank" rel="noopener">Sketchfab</a>.</p>`
          }
        },
        {
          id: "translation", name: { en: "TRANSLATION", fr: "TRADUCTION" }, ext: "TXT",
          body: {
            /* EDIT ME: list your language pairs */
            en: `<p>Translation and localization, with a focus on games and creative projects, where tone matters as much as meaning.</p><p class="tools">LANGUAGES: French ⇄ English</p>`,
            fr: `<p>Traduction et localisation, surtout pour les jeux et les projets créatifs, où le ton compte autant que le sens.</p><p class="tools">LANGUES : français ⇄ anglais</p>`
          }
        },
        {
          id: "cv", name: { en: "RESUME", fr: "CV" }, ext: "TXT",
          body: {
            en: `<p>My full resume and unlisted work are available on request. Ask me through any channel in <a href="#/contact">LINKS & CONTACT</a>.</p>`,
            fr: `<p>Mon CV complet et mes travaux non publiés sont disponibles sur demande. Contactez-moi via n'importe quel canal de <a href="#/contact">LIENS & CONTACT</a>.</p>`
          }
        }
      ]
    },

    /* ------------------------------------------------------------- */
    {
      id: "projects",
      name: { en: "PERSONAL PROJECTS", fr: "PROJETS PERSOS" },
      ext: "DIR",
      intro: {
        en: "Things I make for myself, and with friends.\nEach link opens in a new window.",
        fr: "Ce que je fais pour moi, et avec des amis.\nChaque lien s'ouvre dans une nouvelle fenêtre."
      },
      children: [
        { id: "itch", name: "ITCH.IO", ext: "LNK", href: "https://loupystudio-software.itch.io/",
          body: { en: "Games and interactive content by Loupystudio-software.", fr: "Jeux et contenus interactifs de Loupystudio-software." } },
        { id: "tenkuu", name: "TENKUU NO TOU", ext: "LNK", href: "https://loupystudio-software.itch.io/tenkuu-no-tou",
          body: { en: "A story-driven game I wrote.", fr: "Un jeu narratif que j'ai écrit." } },
        { id: "bandcamp", name: "KAMI SENSEI", ext: "LNK", href: "https://kamisensei.bandcamp.com/",
          body: { en: "My music, on Bandcamp.", fr: "Ma musique, sur Bandcamp." } },
        { id: "deviantart", name: "DEVIANTART", ext: "LNK", href: "https://www.deviantart.com/loupyboy",
          body: { en: "Artworks, logos and album covers.", fr: "Illustrations, logos et pochettes." } },
        { id: "sketchfab", name: "SKETCHFAB", ext: "LNK", href: "https://sketchfab.com/loupyboy",
          body: { en: "3D models.", fr: "Modèles 3D." } },
        { id: "discord", name: "DISCORD", ext: "LNK", href: "https://discord.gg/zCdXX9B",
          body: { en: "The community server: art, games, music and chat.", fr: "Le serveur communautaire : art, jeux, musique et discussions." } },
        { id: "youtube", name: "YOUTUBE", ext: "LNK", href: "https://www.youtube.com/user/loupyboysite",
          body: { en: "Videos.", fr: "Vidéos." } }
      ]
    },

    /* ------------------------------------------------------------- */
    {
      id: "contracts",
      name: { en: "OTHER CONTRACTS", fr: "AUTRES CONTRATS" },
      ext: "DIR",
      intro: {
        en: "Work for clients, and what I can do for you.",
        fr: "Travaux pour des clients, et ce que je peux faire pour vous."
      },
      children: [
        {
          id: "help", name: { en: "HOW I CAN HELP", fr: "VOS BESOINS" }, ext: "TXT",
          body: {
            en: `<p>Need one person who can cover several crafts? I can help with:</p>
<ul>
<li><b>Games</b>: prototypes, gameplay, level design, Unity development</li>
<li><b>Audio</b>: original music, soundtracks, sound design</li>
<li><b>Visuals</b>: logos, covers, illustrations, UI</li>
<li><b>Web</b>: portfolios, showcase sites, interactive pages</li>
<li><b>3D & VR</b>: assets, scenes, virtual reality experiences</li>
<li><b>Writing & translation</b>: game stories, dialogue, FR⇄EN localization</li>
</ul>
<p>Mixing them is where it gets fun: a game with its own soundtrack, a release with its cover and website, all in one coherent style.</p>
<p>&gt; <a href="#/contracts/estimate">Ask for a quote</a></p>`,
            fr: `<p>Besoin d'une seule personne pour plusieurs métiers ? Je peux vous aider pour :</p>
<ul>
<li><b>Jeux</b> : prototypes, gameplay, level design, développement Unity</li>
<li><b>Son</b> : musique originale, bandes-son, sound design</li>
<li><b>Visuels</b> : logos, pochettes, illustrations, interfaces</li>
<li><b>Web</b> : portfolios, sites vitrines, pages interactives</li>
<li><b>3D & VR</b> : assets, scènes, expériences en réalité virtuelle</li>
<li><b>Écriture & traduction</b> : scénarios de jeux, dialogues, localisation FR⇄EN</li>
</ul>
<p>C'est en les mélangeant que ça devient amusant : un jeu avec sa propre bande-son, une sortie avec sa pochette et son site, le tout dans un style cohérent.</p>
<p>&gt; <a href="#/contracts/estimate">Demander un devis</a></p>`
          }
        },
        {
          id: "estimate", name: { en: "REQUEST A QUOTE", fr: "DEMANDER UN DEVIS" }, ext: "TXT",
          body: {
            en: `<p>Every project is different, so every quote is too. To get one, send me a message with:</p>
<ol>
<li>What you'd like to make (game, music, visuals, website...)</li>
<li>Your deadline, if you have one</li>
<li>Your budget range, even a rough one</li>
<li>A few references you like</li>
</ol>
<p>I'll get back to you with questions, a plan and a price. Reach me through <a href="#/contact">LINKS & CONTACT</a>.</p>`,
            fr: `<p>Chaque projet est différent, donc chaque devis aussi. Pour en obtenir un, envoyez-moi un message avec :</p>
<ol>
<li>Ce que vous voulez créer (jeu, musique, visuels, site web...)</li>
<li>Votre échéance, s'il y en a une</li>
<li>Votre fourchette de budget, même approximative</li>
<li>Quelques références que vous aimez</li>
</ol>
<p>Je reviens vers vous avec des questions, un plan et un prix. Contactez-moi via <a href="#/contact">LIENS & CONTACT</a>.</p>`
          }
        },
        {
          id: "clients", name: { en: "CLIENT WORK", fr: "CLIENTS" }, ext: "TXT",
          body: {
            /* EDIT ME: list public client projects here */
            en: `<p>Most client work is under NDA or unlisted. Details and samples are available on request through <a href="#/contact">LINKS & CONTACT</a>.</p>`,
            fr: `<p>La plupart des travaux pour clients sont sous NDA ou non publiés. Détails et extraits disponibles sur demande via <a href="#/contact">LIENS & CONTACT</a>.</p>`
          }
        }
      ]
    },

    /* ------------------------------------------------------------- */
    {
      id: "contact",
      name: { en: "LINKS & CONTACT", fr: "LIENS & CONTACT" },
      ext: "TXT",
      body: {
        en: `<p>Request access to my CV and unlisted content, or just say hi:</p>
<ul class="links">
<li><a href="https://twitter.com/loupyboy" target="_blank" rel="noopener">TWITTER</a> @loupyboy</li>
<li><a href="https://discord.gg/zCdXX9B" target="_blank" rel="noopener">DISCORD</a> community server</li>
<li><a href="https://github.com/Loupyboy" target="_blank" rel="noopener">GITHUB</a> Loupyboy</li>
</ul>
<p>Elsewhere:</p>
<ul class="links">
<li><a href="https://loupystudio-software.itch.io/" target="_blank" rel="noopener">ITCH.IO</a> interactive</li>
<li><a href="https://www.deviantart.com/loupyboy" target="_blank" rel="noopener">DEVIANTART</a> visual</li>
<li><a href="https://www.pixiv.net/member.php?id=17161632" target="_blank" rel="noopener">PIXIV</a> visual</li>
<li><a href="https://sketchfab.com/loupyboy" target="_blank" rel="noopener">SKETCHFAB</a> 3D</li>
<li><a href="https://kamisensei.bandcamp.com/" target="_blank" rel="noopener">BANDCAMP</a> audio</li>
<li><a href="https://soundcloud.com/kamisensei" target="_blank" rel="noopener">SOUNDCLOUD</a> audio</li>
<li><a href="https://www.youtube.com/user/loupyboysite" target="_blank" rel="noopener">YOUTUBE</a> video</li>
</ul>`,
        fr: `<p>Demandez l'accès à mon CV et à mes contenus non publiés, ou dites simplement bonjour :</p>
<ul class="links">
<li><a href="https://twitter.com/loupyboy" target="_blank" rel="noopener">TWITTER</a> @loupyboy</li>
<li><a href="https://discord.gg/zCdXX9B" target="_blank" rel="noopener">DISCORD</a> serveur communautaire</li>
<li><a href="https://github.com/Loupyboy" target="_blank" rel="noopener">GITHUB</a> Loupyboy</li>
</ul>
<p>Ailleurs :</p>
<ul class="links">
<li><a href="https://loupystudio-software.itch.io/" target="_blank" rel="noopener">ITCH.IO</a> interactif</li>
<li><a href="https://www.deviantart.com/loupyboy" target="_blank" rel="noopener">DEVIANTART</a> visuel</li>
<li><a href="https://www.pixiv.net/member.php?id=17161632" target="_blank" rel="noopener">PIXIV</a> visuel</li>
<li><a href="https://sketchfab.com/loupyboy" target="_blank" rel="noopener">SKETCHFAB</a> 3D</li>
<li><a href="https://kamisensei.bandcamp.com/" target="_blank" rel="noopener">BANDCAMP</a> audio</li>
<li><a href="https://soundcloud.com/kamisensei" target="_blank" rel="noopener">SOUNDCLOUD</a> audio</li>
<li><a href="https://www.youtube.com/user/loupyboysite" target="_blank" rel="noopener">YOUTUBE</a> vidéo</li>
</ul>`
      }
    },

    /* ------------------------------------------------------------- */
    {
      id: "quotes",
      name: { en: "QUOTES", fr: "TÉMOIGNAGES" },
      ext: "TXT",
      intro: {
        en: "What clients, collaborators and players say about working with me.",
        fr: "Ce que disent les clients, collaborateurs et joueurs de mon travail."
      },
      /* Add feedback here, newest first. Each entry:
         { text: { en: "...", fr: "..." }, author: "Name", role: { en: "Client, project", fr: "Client, projet" } }
         text/role can also be a plain string if there's only one language. */
      testimonials: [],
      empty: {
        en: "Feedback from clients & users is being collected. Check back soon.",
        fr: "Les retours de clients & utilisateurs arrivent bientôt. Repassez plus tard."
      }
    }
  ]
};
