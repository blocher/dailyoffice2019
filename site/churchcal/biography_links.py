"""Links to the lives of the saints in other churches' books and a blog.

The page or address of each life is kept in data/biography_links.json.
"""

import json
from functools import lru_cache
from pathlib import Path

DATA_FILE = Path(__file__).parent / "data" / "biography_links.json"


def _links(source, place):
    """The links to one source, given the page, the pages with titles, or the address."""
    if not source["pdf"]:
        places = [("", place)]
    elif isinstance(place, int):
        places = [("", f"#page={place}")]
    else:
        places = [(life["title"], f"#page={life['page']}") for life in place]
    return [
        {
            "source": source["name"],
            "origin": source["origin"],
            "title": title,
            "url": source["url"] + end,
            "pdf": source["pdf"],
        }
        for title, end in places
    ]


@lru_cache(maxsize=1)
def _links_by_uuid():
    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    return {
        entry["uuid"]: [
            link
            for source in data["sources"]
            if source["key"] in entry
            for link in _links(source, entry[source["key"]])
        ]
        for entry in data["commemorations"]
    }


def biography_links(commemoration):
    """One link for each source that has its life; none if no source does.

    The origin tells apart books of the same name: the church, or the blog.
    A link has a title only when its source tells several lives (Lydia, Dorcas and Phoebe).
    """
    # The calendar hands over copies of a commemoration (moved to another day, or as
    # the eve of a feast: see BaseModel.copy) with no pk, keeping it in original_pk.
    pk = commemoration.pk or getattr(commemoration, "original_pk", None)
    return _links_by_uuid().get(str(pk), [])
