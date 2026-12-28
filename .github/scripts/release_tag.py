"""Pick the version tag for a merge into main (see .github/workflows/release.yml).

- A promotion PR titled "Promote staging → main: v1.2 (2026-12-27)" is tagged v1.2.
- A hotfix (head branch hotfix/…) bumps the patch of the latest version: v1.1 → v1.1.1.
- A manual run tags with the version it was given.
Anything else stops with a message instead of guessing a number.
"""

import json
import os
import re
import subprocess
import sys

VERSION = re.compile(r'^v(\d{1,3})\.(\d+)(?:\.(\d+))?$')  # 1-3 digit major: never an old date tag
IN_TITLE = re.compile(r'(?<![\w.])v\d{1,3}\.\d+(?:\.\d+)?(?![\w.])')


class NoVersion(Exception):
    pass


def parse(tag):
    match = VERSION.match(tag)
    return tuple(int(part or 0) for part in match.groups()) if match else None


def latest(tags):
    versions = [v for v in map(parse, tags) if v]
    return max(versions) if versions else None


def pick(tags, title='', head='', given=''):
    """The tag for this release, or NoVersion explaining what to do."""
    if given:
        tag = given.strip()
        if not tag.startswith('v'):
            tag = 'v' + tag
        if not parse(tag):
            raise NoVersion(f'"{given}" is not a version like v1.2 or v1.2.1.')
    elif head.startswith('hotfix/'):
        last = latest(tags)
        if not last:
            raise NoVersion('No earlier version tag to bump for this hotfix. Run Release by hand with a version.')
        tag = f'v{last[0]}.{last[1]}.{last[2] + 1}'
    else:
        found = IN_TITLE.findall(title)
        if len(found) != 1:
            raise NoVersion(f'Put one version in the pull request title, like "Promote staging → main: v1.2". '
                            f'Title was: "{title}". Then run Release by hand with that version.')
        tag = found[0]
    if tag in tags:
        raise NoVersion(f'{tag} is already a tag. Run Release by hand with the next version.')
    if (last := latest(tags)) and parse(tag) <= last:
        raise NoVersion(f'{tag} is not newer than the latest version, v{".".join(map(str, last))}.')
    return tag


def gh(*args):
    return subprocess.run(['gh', *args], check=True, capture_output=True, text=True).stdout


def merged_pr(repo, sha):
    """The pull request that this push to main merged, if any."""
    prs = json.loads(gh('api', f'repos/{repo}/commits/{sha}/pulls'))
    merged = [p for p in prs if p.get('merged_at') and p['base']['ref'] == 'main']
    return merged[0] if merged else {}


def main():
    tags = subprocess.run(['git', 'tag', '--list'], check=True, capture_output=True, text=True).stdout.split()
    given = os.environ.get('INPUT_VERSION', '')
    pr = {} if given else merged_pr(os.environ['REPO'], os.environ['GITHUB_SHA'])
    try:
        tag = pick(tags, title=pr.get('title', ''), head=pr.get('head', {}).get('ref', ''), given=given)
    except NoVersion as reason:
        print(f'::error::No release tag: {reason}')
        return 1
    print(f'Tagging {tag}')
    with open(os.environ['GITHUB_OUTPUT'], 'a') as out:
        out.write(f'tag={tag}\n')
    return 0


if __name__ == '__main__':
    sys.exit(main())
