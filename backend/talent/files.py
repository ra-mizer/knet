"""Sending talent's files a piece at a time, so big videos can be played and
downloaded without one long request (the server ends those after a minute)."""

import mimetypes
import re

from django.http import FileResponse, Http404, HttpResponse

CHUNK_BYTES = 4 * 1024 * 1024


def file_response(request, file):
    """The file, or the part a Range header asks for (at most CHUNK_BYTES of it;
    browsers then ask for the next part)."""
    try:
        handle = file.open("rb")
    except FileNotFoundError:
        raise Http404("The file is missing.")
    content_type = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
    asked = re.fullmatch(r"bytes=(\d*)-(\d*)", request.headers.get("Range", ""))
    if not asked or not any(asked.groups()):
        response = FileResponse(handle, content_type=content_type)
        response["Accept-Ranges"] = "bytes"
        return response
    with handle:
        size = file.size
        first, last = asked.groups()
        if first:
            start, end = int(first), min(int(last) if last else size - 1, size - 1)
        else:  # "bytes=-500" is the last 500.
            start, end = max(size - int(last), 0), size - 1
        if start > end:
            return HttpResponse(status=416, headers={"Content-Range": f"bytes */{size}"})
        end = min(end, start + CHUNK_BYTES - 1)
        handle.seek(start)
        response = HttpResponse(handle.read(end - start + 1), status=206, content_type=content_type)
    response["Accept-Ranges"] = "bytes"
    response["Content-Range"] = f"bytes {start}-{end}/{size}"
    return response
