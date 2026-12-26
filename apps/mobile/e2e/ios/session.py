"""Splits the output of a Maestro session that stops at the first failing flow into one result per flow:
<out>/<flow>.xml and <out>/maestro-<flow>/<flow>/. Prints how many flows passed."""

import sys
import xml.etree.ElementTree as ET
from pathlib import Path


def split(out: Path, session: str) -> int:
    report = out / f"{session}.xml"
    if not report.is_file() or report.stat().st_size == 0:
        return 0
    passed = 0
    for suite in ET.parse(report).getroot().iter("testsuite"):
        for case in suite.iter("testcase"):
            name = case.attrib["name"]
            failures = int(case.get("status") != "SUCCESS")
            passed += 1 - failures
            root = ET.Element("testsuites")
            result = ET.SubElement(root, "testsuite", suite.attrib)
            result.attrib.update(tests="1", failures=str(failures), time=case.get("time", "0"), timestamp=case.get("timestamp", ""))
            result.append(case)
            ET.ElementTree(root).write(out / f"{name}.xml", encoding="UTF-8", xml_declaration=True)
            target = out / f"maestro-{name}"
            target.mkdir(exist_ok=True)
            (out / f"maestro-{session}" / name).rename(target / name)
    report.unlink()
    return passed


print(split(Path(sys.argv[1]), sys.argv[2]))
