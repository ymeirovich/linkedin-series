# I'm a lazy instructional designer. That's why I ship.

I'm building a 7-module certification course, with 48 topics, and 119 discrete skills a learner has to internalize.

I've completed each topic without much iteration, but doing so required some initial efforts that I’m only now reaping the benefits.

I'm not faster than other instructional designers. I'm just unwilling to do any task a second time if I can help it. That unwillingness has turned out to be the most useful constraint I've ever worked under.

Laziness, done properly, is an engineering discipline.

## The question I use

Here's how I tell whether someone's AI production workflow is real. I ask what happens when the narration changes. How do they handle deviations and inconsistencies in the source material and the production output? How do they know the AI generated output is correct? 

For example, what happens when the AI-generated animation requested isn’t generated as expected?

Most answers come down to: we redo the animation.

Which means the animation input was not derived correctly. For example, it could have been hand-fitted to a voice track. The fit *is* the work, and the fit has to happen again every time anything upstream moves. Four scenes, four re-fits. A manual process. 

There’s a better way.

Mine runs the other direction. I create a new Synthesia video using a script and quickly generate the video. Synthesia returns a subtitle file (SRT/VTT) with real timings. Those timings feed the animation prompts. The motion is generated from the voice rather than matched to it afterward.

To accomplish this pipeline, you need to construct your animation into Beats. Beats are each change of scene, or change in concept presented. Usually, it’s when the animation moves and then stops. When settled, that's a beat. Moves again, another beat. Say you have a timeline of four markers and you are moving a circle along the timeline. Each time the circle moves from one marker to another you have a beat. The narration should sync to that beat.

Give the SRT/VTT to the AI model and ask it to time the animation according to the narration beats. The composition follows.

That isn't a clever trick. It's just refusing to hold two things in sync by hand.

## What I build instead of working

Three habits, roughly in order of how much time they've saved me.

**Frameworks before content.** There's a stable layer: course architecture, skill inventory, vocabulary standard, design references. Everything learner-facing is generated from it. Outlines, production briefs, animation specs.

When a brief contradicts the outline, I don't fix the brief. I go up, correct the reference, and regenerate everything below it. Remember that the extra effort of fixing upstream improves your accuracy with future downstream generations. Today you fix due to Outline 1, but tomorrow, that same problem will not appear in Outline 2 post-fix. 

That costs ten minutes. It's also the only reason the course doesn't drift. The tempting move is always the local patch, and the local patch is how a curriculum quietly becomes 48 documents that disagree with each other.

These continual upstream fixes ensure that the course story stays consistent and prevents exhaustive review post-production. This discipline means that the character script in Topic 1.6 is consistent with a reference made to it in Topic 3.4. 

**Tools before tasks.** When I catch myself checking the same thing twice, I write the checker.

`audit-compositions.mjs` reads every animation composition, checks it against roughly 40 mechanical defect rules, and fires while the file is still open. Not at commit time. A commit is the end of an animation job, which is the worst possible moment to be told something's wrong.

There's a parser that reads production briefs and throws on malformed input rather than guessing. There's a classifier that flags *I'm not sure* instead of picking.

None of these is impressive alone. Together they mean I've stopped being the quality gate. I codify every repetitive task I can think of. Previously, I spent countless hours generating the structure and governance for this process, but now I see myself as the conductor of an orchestra.

**Parallel over sequential.** I run several agents at once on parallel work, one producing and one verifying and one on mechanical checks, and I route them by cost. Heavy model for judgment and synthesis. Cheaper model for templated production. Cheapest for the deterministic checks, which turn out to be most of the volume.

For example, as I’m finishing Module 1 and am running the prompts to generate the animations, another AI session is generating Module 2’s outline. I switch contexts just to make sure I haven’t run into issues. Doing this means that each session must stand on its own and there are no dependencies between them. Module 2 does not rely upon input from Module 1\.

## The line that governs all of it

*If output is identical given the same input, it's a script — never a model call.*

I wrote that line down after burning most of a Tuesday re-prompting an animation that would not converge. Turn after turn. Small corrections with nothing sticking. I burned so many tokens. Eventually I noticed I was asking a language model to do arithmetic.

Most AI workflows are slow for exactly this reason. The model isn't the bottleneck. People are spending model calls on work that has one correct answer, then paying again to fix the variance they introduced.

## The part that isn't solved

Claim extraction, the stage that pulls verified sourced statements out of raw material, is still largely hand-built in my pipeline. Everything upstream of it is automated. Everything downstream depends on it. It's the weakest link and I know exactly where it is.

So, if the documentation makes a claim, how do I know it’s currently true? Documentation is almost always out-of-date and I don’t want to perpetuate inaccurate concepts. The answer is to validate in the UI. I’ve automated that process as well, and I’ll cover that process in a future post. 

## The uncomfortable part

Anyone can generate a training module now. The demos are real, and they're genuinely good.

What almost nobody can do is generate the same module quality consistently. Change one upstream fact and regenerate all 48 topics cleanly. Prove the output still matches the source. Hand the pipeline to a colleague and have it produce the same thing.

The gap between producing something and producing it *repeatably* is most of the actual job. It also doesn't demo well, which is why so few people build for it.

I'm lazy. I built it because doing all of this by hand a second time sounded worse.

---

*Next week: the mistake I stopped making — fixing it downstream.*  