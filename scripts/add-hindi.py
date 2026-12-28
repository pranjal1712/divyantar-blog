"""Makes Hindi posts from text files. Picture, date, category and so on are copied from the English post.
Use: python3 scripts/add-hindi.py FILE.txt ...   Each post in a file: "@@ slug", then "T:" title, "D:" description, "A:" short answer, then the text."""
import json, pathlib, re, sys
root = pathlib.Path(__file__).resolve().parent.parent / 'src/content/posts'
for file in sys.argv[1:]:
    for part in re.split(r'^@@ ', pathlib.Path(file).read_text(encoding='utf-8'), flags=re.M)[1:]:
        slug, t, d, a, body = part.split('\n', 4)
        en = (root / 'en' / f'{slug.strip()}.md').read_text(encoding='utf-8')
        _, head, en_body = en.split('---\n', 2)
        new = {'title': t, 'description': d, 'answer': a}
        lines = []
        for line in head.splitlines():
            key = line.split(':')[0]
            lines.append(f"{key}: {json.dumps(new[key][3:].strip(), ensure_ascii=False)}" if key in new else line)
        (root / 'hi' / f'{slug.strip()}.md').write_text('---\n' + '\n'.join(lines) + '\n---\n' + body.strip() + '\n', encoding='utf-8')
        # The Hindi post must have the same parts as the English one
        shape = lambda s: [len(re.findall(p, s, re.M)) for p in (r'^## ', r'^\|', r'^\d+\. ', r'^- ', r'\]\(')]
        nums = lambda s: sorted(re.findall(r'\d+', re.sub(r'\(/blog[^)]*\)', '', s)))
        if shape(body) != shape(en_body): print('DIFFERENT SHAPE', slug, shape(en_body), shape(body))
        x, y = nums(en_body), nums(body)
        diff = [n for n in set(x + y) if x.count(n) != y.count(n)]
        if diff: print('numbers', slug, sorted(diff, key=int))
