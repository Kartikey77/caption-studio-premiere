"""Build a private Caption Studio installer using templates from local Premiere."""

import argparse
import gzip
import io
import json
import re
from pathlib import Path
from xml.etree import ElementTree
from zipfile import BadZipFile, ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parent
PLUGIN_FILES = (
    "manifest.json", "index.html", "styles.css", "main.js", "core.js",
    "premiere.js", "typography.js", "font-metrics.json",
)
LOGO_FILES = (
    "caption-studio-logo.png", "caption-studio-logo-48.png",
    "caption-studio-logo-48@1x.png", "caption-studio-logo-48@2x.png",
)


def read_template(path):
    with ZipFile(path) as template:
        definition = template.read("definition.json")
        thumbnail = template.read("thumb.png")
        with ZipFile(io.BytesIO(template.read("project.prgraphic"))) as project:
            name, = [name for name in project.namelist() if name.endswith(".prproj")]
            xml = gzip.decompress(project.read(name)).decode("utf-8")
    return name, xml, definition, thumbnail


def extract_plate(xml):
    project = ElementTree.fromstring(xml)
    shape = project.find("./VideoFilterComponent[@ObjectID='74']")
    if shape is None or shape.findtext("Component/InstanceName") != "Line Upper":
        raise ValueError("This version of Bold Presents has an unsupported shape layout.")
    refs = [param.attrib["ObjectRef"] for param in shape.findall("Component/Params/Param")]
    if len(refs) != 18:
        raise ValueError("This version of Bold Presents has an unsupported shape layout.")

    # Preserve the XML spelling used by Premiere's graphics renderer.
    blocks = []
    for object_id in ["74", *refs]:
        pattern = rf'<([\w]+)\b[^>]*\bObjectID="{object_id}"[^>]*>[\s\S]*?</\1>'
        block = re.search(pattern, xml)
        if not block:
            raise ValueError(f"Missing shape data in Bold Presents ({object_id}).")
        blocks.append(block.group())
    return "\n".join(blocks)


def find_templates():
    candidates = sorted(Path("/Applications").glob("Adobe Premiere*/*.app/Contents/Essential Graphics"))
    matches = [folder for folder in candidates if (folder / "Basic Title.mogrt").is_file()
               and (folder / "Titles" / "Bold Presents.mogrt").is_file()]
    if not matches:
        raise ValueError("Pass --templates with the path to Premiere's Essential Graphics folder.")
    return matches[-1]


def build(templates):
    name, xml, definition, thumbnail = read_template(templates / "Basic Title.mogrt")
    if not all(token in xml for token in ('ObjectID="65"', 'ObjectID="71"', "<Name>Source Text</Name>")):
        raise ValueError("This version of Basic Title has an unsupported layout.")
    _, shape_xml, _, _ = read_template(templates / "Titles" / "Bold Presents.mogrt")
    plate = extract_plate(shape_xml)
    version = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))["version"]
    output = ROOT / "dist" / f"Caption-Studio-{version}.ccx"
    output.parent.mkdir(exist_ok=True)
    with ZipFile(output, "w", ZIP_DEFLATED) as installer:
        for name_on_disk in PLUGIN_FILES:
            installer.write(ROOT / name_on_disk, name_on_disk)
        for logo in LOGO_FILES:
            installer.write(ROOT / logo, f"assets/{logo}")
        installer.writestr("assets/base.xml", xml)
        installer.writestr("assets/base-definition.json", definition)
        installer.writestr("assets/base-project-name.txt", name)
        installer.writestr("assets/thumb.png", thumbnail)
        installer.writestr("assets/plate-layer.xml", plate)
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--templates", type=Path, help="Path to Premiere's Essential Graphics folder")
    args = parser.parse_args()
    try:
        print(build(args.templates or find_templates()))
    except (OSError, KeyError, ValueError, BadZipFile, ElementTree.ParseError) as error:
        parser.exit(1, f"Caption Studio build failed: {error}\n")
