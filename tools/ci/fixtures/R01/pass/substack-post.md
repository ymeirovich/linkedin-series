# Counting what is in the folder

I shipped the first draft with a mistake in it. I had counted 12 clips, but the folder held 9.

That is a small error, and it took me ten minutes to find because I trusted my own notes instead of opening `clips.json` and reading the list line by line. The count in my head had been stale since Monday, when I deleted 3 test files and told nobody.

So I check the folder first now.

Each week I keep a plain log in notes.md. It holds what I changed and what I deleted, plus whatever I still have to test. The log is dull to read, but it saved the second draft, which went out with the right number and a clip that played on the first try.

Short notes beat good memory.

The fix took one line. I wrote a small script that lists the clips and prints the count, so the number in the post comes from the folder and not from me.

It still fails on days when I forget to run it. That happened on a Friday, with 4 posts waiting.

Now the script runs before every export. I stopped counting by hand.
