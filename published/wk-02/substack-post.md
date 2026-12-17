# The mistake I stopped making: fixing it downstream.

Question... how do you take a waterfall of information and turn it, accurately, into one clear stream of content? Answer... governance.

Building a course is like weaving on a loom. You have many threads, and if you tie one wrong knot the pattern distorts further along with every row you add. So you stay vigilant. You catch the wrong knots and fix them as you go.

Technical training material can be delivered a multitude of ways. You can focus on the features. You can focus on how the components work together. You can tell a story and use imagery and metaphor to carry the complex concepts. Whatever direction you choose, the moment you start cross-cutting ideas across 48 topics, you are going to hit conflicts.

In my case the source material spans multiple documents and formats, and a good deal of it is incomplete or out of date. I still needed to build something engaging, comprehensive and coherent out of it.

So how did I do it?

I started by keeping 23 versioned governing documents, told through storytelling. Course Architecture. Character Bible. Pain Value Map. They exist so that 48 topics across 7 modules stay consistent with each other without me re-reading all of them every time one fact changes. For example, Module 5 Topic 3 has to follow what was taught back in Module 2 Topic 6.

I'm one person doing a job that normally takes a team. Plenty of instructional designers will recognise that. I couldn't do it alone, which is where Claude comes in as my assistant and partner in crime.

The system has a failure mode, though. I spent weeks feeding it before I noticed I was the one doing the feeding.

## The instinct

Say I open the Module 2 Topic 4 brief and find a sentence that's wrong. Not wrong in spirit. Wrong against the source document it was generated from. The source says one thing, the brief says another, and somewhere between them the two came apart. That's a content inconsistency defect, and it stops production until it's handled.

The obvious move is to fix the sentence in front of you. It's open. You can see exactly what's wrong with it. Fixing it takes ten seconds.

What that buys you is one correct sentence in one document out of 48. The source underneath is still wrong, so the next brief generated from it arrives carrying the same defect, freshly made, looking like a new problem. I wasn't fixing a mistake. I was re-manufacturing it on a schedule and calling each appearance bad luck.

Like you, I have deadlines and I have to move fast. So I automate content generation as far as it will go, and I hold off on hand-editing until human validation, right before publishing. By then the structure is in place and I'm making small edits only. It will never be 100% perfect. It is close enough that my SMEs have validated the output.

## What upstream means, worked through

Every one of my 48 topics comes from the same small set of reference documents. Course architecture, skill inventory, vocabulary standard, design references. Picture a tree. Those references are the root. Every brief, outline and video script is a leaf grown from it.

Patch a leaf and you have fixed one leaf. The root is unchanged, so every other leaf that grew from it is still carrying the defect. Every brief in Module 2. Every script downstream of those. And you no longer know which ones, because you were never looking at the root. You were looking at whichever leaf happened to be open when you noticed.

Fix the root and regenerate instead. Slower the first time, and it feels wasteful, because you are throwing away downstream work that looked fine. What you get back is that the next 48 documents are correct because of how they were made, not because you remembered to check them.

A rule, not a feeling.

For example: when the Topic 2.3 brief contradicts the Module 2 outline it was generated from, the brief is never the thing I edit. I go up, correct the outline, bump it, and regenerate the brief from the corrected version. The regenerated brief usually differs from my hand-patch in two or three other places I hadn't noticed were wrong. Those places are the actual argument for doing it this way.

This is where Claude acts as a partner as much as an assistant. It executes the work, and it reads over my shoulder and catches the details I would have walked past. There is too much information moving at once for one person to hold structure, integrity and quality steady across 48 topics, consistently, on a deadline. I need something that can hold the whole shape of the course and the specific path through it at the same time.

## Where the drift was hiding

One of my reference documents tracks the version number of every other reference document it depends on. A registry of registries. I went looking for a single stale entry, mostly to prove a point to myself, and found seven.

The worst was seven revisions behind. Seven times somebody updated a source document and never told the registry that was supposed to be tracking it. Somebody meaning me, every time. For example, the entry for the course architecture still pointed at a version three revisions old, quietly wrong every time anything across the 7 modules trusted it as current.

Nothing looked broken. The registry opened, all 23 entries parsed, and each had a version number sitting in the right field. They were just the wrong numbers, and a wrong number is worse than a missing one. A blank field asks you to go check. A wrong one tells you not to bother.

Then I worked out why it had gone unnoticed that long, which is the part I'd rather not write down.

Those governing documents aren't in version control. Everything downstream of them is. The scripts, the compositions, all of it tracked, all of it diffable. But the repo uses a root allowlist, and the folder holding the documents that govern the whole course never got added back in. Their entire history is dated copies in `previous versions/` folders: 37 folders, 149 retained files. No diff. No way to ask a machine what changed between one revision and the next.

I built the allowlist. I burned a lot of tokens building everything on top of it.

## What I do differently now

When I find a defect, I ask which document it belongs to before I touch anything. If the honest answer is the source, that's where the edit goes, and everything underneath gets regenerated from it. Including work that looked perfectly fine five minutes earlier.

I've also stopped letting the same AI session both produce a fix and confirm it worked. An AI session self-rationalizes. Inside one session it defends the work it has already done and will tell you that work is correct. A process that grades its own homework talks itself into a passing grade. For example, I'll correct a source and, in the same motion, decide the regeneration must be clean, because I already want it to be. Splitting those jobs across separate sessions, one correcting Module 2 and another doing nothing but checking what came out, deserves its own post, once I've run it that way long enough to say something true about it.

Create your work in one chat session. Validate it in a different one.

## The part that isn't solved

Nothing tells me the moment a source changes and a document downstream hasn't caught up. I go looking, but only once something else has already made me suspicious.

That's not a gap I can close with a script yet, because there's nothing to watch. A history kept as 137 dated copies emits no event when one of them changes. A registry that only tells the truth when you interrogate it isn't a safeguard. It's a filing cabinet with good handwriting.

And it's hard to ask AI to find something you don't know exists.

## The uncomfortable part

Two positions I'll hold even when they cost me.

The first. I would rather regenerate all 48 downstream documents than patch one, even when the patch takes five minutes and the regeneration takes an afternoon. The five-minute patch is never five minutes. It's five minutes now and an unknown number of quiet mismatches later, spread across documents nobody is looking at.

The second is harder to say out loud. The documents that govern this entire course are the least version-controlled thing I own. 149 dated copies in `previous versions/` folders, standing in for a history. I've automated the layers above them well enough that the output looks right, and looking right is exactly what let the drift sit there for seven revisions. I'm not going to call that fine because nothing has visibly broken yet.

I'm not fixing documents anymore. I'm fixing whatever generates them. And slowly, the part that doesn't yet know when they've changed.

---

*Next week: I turned onboarding calls into the documentation that didn't exist.*
