"""Map the published NYPD offense labels to the atlas's display categories."""

GROUPS = [
    ("person", "fatal", "#b34264", (
        "MURDER & NON-NEGL. MANSLAUGHTER", "HOMICIDE-NEGLIGENT-VEHICLE",
        "HOMICIDE-NEGLIGENT,UNCLASSIFIE",
    )),
    ("person", "assault", "#ff6576", (
        "ASSAULT 3 & RELATED OFFENSES", "FELONY ASSAULT", "OFFENSES AGAINST THE PERSON",
        "KIDNAPPING & RELATED OFFENSES", "CHILD ABANDONMENT/NON SUPPORT 1",
    )),
    ("person", "sexual-offenses", "#ec7abe", ("SEX CRIMES", "RAPE")),
    ("person", "robbery", "#ff8b59", ("ROBBERY",)),
    ("person", "harassment", "#ffa9bc", ("HARRASSMENT 2",)),
    ("property", "theft", "#ffd174", (
        "GRAND LARCENY", "PETIT LARCENY", "POSSESSION OF STOLEN PROPERTY", "OTHER OFFENSES RELATED TO THEFT",
    )),
    ("property", "vehicle-theft", "#ffc05c", (
        "GRAND LARCENY OF MOTOR VEHICLE", "PETIT LARCENY OF MOTOR VEHICLE", "UNAUTHORIZED USE OF A VEHICLE",
    )),
    ("property", "trespass-damage", "#e6ac69", (
        "BURGLARY", "CRIMINAL TRESPASS", "BURGLAR'S TOOLS", "CRIMINAL MISCHIEF & RELATED OF", "ARSON",
    )),
    ("property", "fraud", "#b9ca7e", (
        "FORGERY", "FRAUDS", "THEFT-FRAUD", "OFFENSES INVOLVING FRAUD", "FRAUDULENT ACCOSTING",
    )),
    ("other", "weapons", "#c6a2ff", ("DANGEROUS WEAPONS",)),
    ("other", "traffic", "#8bbfff", ("VEHICLE AND TRAFFIC LAWS", "INTOXICATED & IMPAIRED DRIVING")),
    ("other", "public-order", "#7edbc9", (
        # This category also preserves any newly published labels pending review.
    )),
]

CATEGORIES = [
    {"group": group, "id": category_id, "color": color}
    for group, category_id, color, _ in GROUPS
]
CATEGORY_BY_OFFENSE = {
    offense: index for index, (_, _, _, offenses) in enumerate(GROUPS) for offense in offenses
}

VEHICLE_THEFT_DETAILS = {
    "GRAND LARCENY": (
        "LARCENY,GRAND FROM TRUCK",
        "LARCENY,GRAND FROM VEHICLE/MOTORCYCLE",
        "LARCENY,GRAND OF VEHICULAR/MOTORCYCLE ACCESSORIES",
    ),
    "PETIT LARCENY": (
        "LARCENY,PETIT FROM AUTO",
        "LARCENY,PETIT FROM TRUCK",
        "LARCENY,PETIT OF LICENSE PLATE",
        "LARCENY,PETIT OF VEHICLE ACCES",
    ),
    "POSSESSION OF STOLEN PROPERTY": ("STOLEN PROPERTY-MOTOR VEH", "STOLEN PROP-MOTOR VEHICLE"),
}


def complaint_category(label, detail):
    if detail.startswith(VEHICLE_THEFT_DETAILS.get(label, ())):
        return CATEGORY_BY_OFFENSE["GRAND LARCENY OF MOTOR VEHICLE"]
    return CATEGORY_BY_OFFENSE.get(label, len(CATEGORIES) - 1)
