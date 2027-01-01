from django.core.management.base import BaseCommand
from django.db import transaction

from resources.models import Resource

C = Resource.Category

# Vendors and services in Sarasota and Hollywood, Florida, from the businesses' and agencies'
# own websites where possible, otherwise directories (checked December 2026).
RESOURCES = [
    # Sarasota
    {
        "company_name": "Sarasota County Film & Entertainment Office",
        "category": C.PERMITS,
        "phone": "(941) 309-1200",
        "email": "info@filmsarasota.com",
        "website": "https://edcsarasotacounty.com/permit-info/",
        "address": "301 N Cattlemen Rd, Suite 203, Sarasota, FL 34232",
        "notes": "Ext. 104. Film permits for Sarasota County and its cities, the City of Sarasota included. "
        "Longboat Key has its own process and fees; contact the town directly.",
    },
    {
        "company_name": "City of Sarasota (City Hall)",
        "category": C.PERMITS,
        "phone": "(941) 263-6000",
        "email": "ContactUs@sarasotafl.gov",
        "website": "https://www.sarasotafl.gov/I-Want-to/Permit-a-Film-Production",
        "address": "1565 1st St, Sarasota, FL 34236",
        "notes": "General city line. Film permits go through the Sarasota County Film & Entertainment Office.",
    },
    {
        "company_name": "Sarasota Catering Company",
        "category": C.CATERING,
        "phone": "(941) 927-7675",
        "address": "6544 Superior Ave, Sarasota, FL 34231",
        "notes": "Business and corporate catering in Sarasota and Manatee counties. Details are from a "
        "directory listing; confirm before booking.",
    },
    {
        "company_name": "Mattison's Catering",
        "category": C.CATERING,
        "phone": "(941) 921-3400",
        "website": "https://www.mattisons.com/catering/catering-packages",
        "address": "7275 S Tamiami Trail, Sarasota, FL 34231",
        "notes": "Full-service catering for corporate events and private parties, run from the Mattison's "
        "Forty-One restaurant.",
    },
    {
        "company_name": "CCAV Event Production & Rentals",
        "category": C.TECHNICAL,
        "phone": "(941) 954-8000",
        "address": "680 Apex Rd, Sarasota, FL 34240",
        "notes": "Stage lighting, sound, LED video walls and a mobile stage. Office Mon–Fri 8:30am–5pm. "
        "Details are from directory listings; confirm before booking.",
    },
    {
        "company_name": "U.S. Tent Rental",
        "category": C.RENTALS,
        "phone": "(941) 727-3311",
        "email": "info@ustentrental.com",
        "website": "https://ustentrental.com",
        "address": "7600 Matoaka Rd, Sarasota, FL 34243",
        "notes": "Tents, furniture, linens, lighting, flooring and event setup. Toll-free: (888) 334-8368.",
    },
    {
        "company_name": "Sunbelt Rentals – Sarasota (#224)",
        "category": C.RENTALS,
        "phone": "(941) 351-1137",
        "website": "https://www.sunbeltrentals.com",
        "address": "1851 Whitfield Ave, Sarasota, FL 34243",
        "notes": "General equipment and tool rentals. Mon–Fri 7am–5pm, closed weekends.",
    },
    {
        "company_name": "Marina Jack Yacht Basin",
        "category": C.RENTALS,
        "phone": "(941) 955-9488",
        "website": "https://marinajacks.com",
        "address": "2 Marina Plaza, Sarasota, FL 34236",
        "notes": "Downtown Sarasota marina; separate charter and boat rental companies sail from here. Listed "
        "hours 8am–6pm daily. VHF 16.",
    },
    {
        "company_name": "Sarasota Bradenton International Airport (SRQ)",
        "category": C.TRANSPORTATION,
        "phone": "(941) 359-2770",
        "website": "https://flysrq.com",
        "address": "6000 Rick Piccolo Cir, Sarasota, FL 34243",
        "notes": "Press 2 for recorded airport information. Airport operations: ext. 4300. Older listings give "
        "the street as Airport Circle.",
    },
    {
        "company_name": "Siesta Trolley & Transportation",
        "category": C.TRANSPORTATION,
        "phone": "(941) 915-3232",
        "website": "https://visitsarasota.com/transportation/siesta-trolley-transportation-inc",
        "notes": "Serves the Sarasota area. Chauffeured sedans, vans, limousines, minibuses, motor coaches and "
        "trolleys.",
    },
    {
        "company_name": "City of Sarasota Utility Billing",
        "category": C.UTILITIES,
        "phone": "(941) 263-6260",
        "website": "https://www.sarasotafl.gov/government/financial-administration/utility-billing-services",
        "notes": "Water and sewer accounts, Mon–Fri 8am–4:30pm. Leaks, low pressure and water or sewer "
        "emergencies, any time: (941) 263-6884.",
    },
    {
        "company_name": "The Home Depot – Sarasota (#255)",
        "category": C.STORES,
        "phone": "(941) 329-2733",
        "website": "https://www.homedepot.com/l/Sarasota/FL/Sarasota/34233/255",
        "address": "4111 Cattlemen Rd, Sarasota, FL 34233",
        "notes": "Pro Service Desk number above. Rental Center: (941) 329-2730. Mon–Sat 6am–10pm; Sunday "
        "closing time varies by listing, so call ahead.",
    },
    {
        "company_name": "Walmart Supercenter – Sarasota (#2459)",
        "category": C.STORES,
        "phone": "(941) 379-3550",
        "website": "https://www.walmart.com/store/2459",
        "address": "4381 Cattlemen Rd, Sarasota, FL 34233",
        "notes": "Groceries, craft services supplies and general merchandise. Open daily 6am–11pm.",
    },
    {
        "company_name": "Sarasota Memorial Hospital",
        "category": C.MEDICAL,
        "phone": "(941) 917-9000",
        "website": "https://www.smh.com/Contact-Us",
        "address": "1700 S Tamiami Trail, Sarasota, FL 34239",
        "notes": "Main hospital line, Sarasota campus. For emergencies call 911.",
    },
    {
        "company_name": "Sarasota Police Department (non-emergency)",
        "category": C.MEDICAL,
        "phone": "(941) 316-1199",
        "website": "https://www.sarasotapd.org/your-spd/contact-us",
        "address": "2099 Adams Ln, Sarasota, FL 34237",
        "notes": "Non-emergency line. Main number: (941) 263-6773. Outside the city limits, the Sarasota County "
        "Sheriff's non-emergency line is (941) 316-1201. Emergencies: 911.",
    },
    {
        "company_name": "Hyatt Place Sarasota/Bradenton Airport",
        "category": C.LODGING,
        "phone": "(941) 554-5800",
        "address": "950 University Pkwy, Sarasota, FL 34234",
        "notes": "Near SRQ airport. Meeting space and group rates; ask for sales.",
    },
    {
        "company_name": "Hampton Inn & Suites Sarasota/Bradenton Airport",
        "category": C.LODGING,
        "phone": "(941) 355-8140",
        "address": "975 University Pkwy, Sarasota, FL 34243",
        "notes": "Near SRQ airport. Details are from a directory listing; confirm before booking.",
    },
    # Hollywood
    {
        "company_name": "City of Hollywood Parks, Recreation & Cultural Arts",
        "category": C.PERMITS,
        "phone": "(954) 921-3404",
        "email": "prcaadmin@hollywoodfl.org",
        "website": "https://www.hollywoodfl.org",
        "address": "1405 S 28th Ave, Hollywood, FL 33020",
        "notes": "City parks, facility reservations and special event applications. Film permits in Hollywood go "
        "through Film Lauderdale.",
    },
    {
        "company_name": "CA Catering",
        "category": C.CATERING,
        "phone": "(954) 920-3911",
        "address": "2011 Johnson St, Suite 205, Hollywood, FL 33020",
        "notes": "Full-service, off-premise caterer for corporate and private events, founded in 1989. Details are "
        "from directory listings, and one lists it as closed; call before planning around them.",
    },
    {
        "company_name": "Showstar Audio Visual",
        "category": C.TECHNICAL,
        "phone": "(954) 391-8237",
        "website": "https://festivalnet.com/Showstar-Audio-Visual",
        "notes": "Hollywood, FL. Sound systems and A/V rental, design and event support. Details are from a "
        "directory listing that also mentions Miami; confirm before booking.",
    },
    {
        "company_name": "Herc Rentals – Hollywood (formerly H&E)",
        "category": C.RENTALS,
        "phone": "(754) 764-1200",
        "website": "https://www.hercrentals.com/locations/hollywood-fl",
        "address": "2200 N 30th Rd, Hollywood, FL 33021",
        "notes": "Lifts and general equipment. Mon–Fri 7am–5pm, on call weekends and holidays. Phone and hours are "
        "from the former H&E branch page; confirm them.",
    },
    {
        "company_name": "Hollywood Marina",
        "category": C.RENTALS,
        "phone": "(954) 921-3035",
        "address": "700 Polk St, Hollywood, FL 33019",
        "notes": "City-run marina on the Intracoastal Waterway, with dockage and fuel. Listed hours 7am–5:30pm daily. "
        "VHF 16, working channel 68.",
    },
    {
        "company_name": "U-Haul – Box and Move 2 (Hollywood)",
        "category": C.TRANSPORTATION,
        "phone": "(954) 889-1326",
        "website": "https://www.uhaul.com/Locations/Truck-Rentals-near-Hollywood-FL/033585",
        "address": "1128 N Federal Hwy, Suite 103, Hollywood, FL 33020",
        "notes": "Truck rentals. Mon–Fri 8am–4:30pm, Sat–Sun 8am–noon.",
    },
    {
        "company_name": "Publix – Hollywood Circle (#1554)",
        "category": C.STORES,
        "phone": "(954) 927-7879",
        "website": "https://www.publix.com/locations/1554-publix-hollywood-circle",
        "address": "1740 Polk St, Hollywood, FL 33020",
        "notes": "Groceries, pharmacy and craft services supplies, downtown. Catering orders: (833) 722-8377.",
    },
    {
        "company_name": "Margaritaville Hollywood Beach Resort",
        "category": C.LODGING,
        "phone": "(954) 874-4444",
        "website": "https://www.margaritavilleresorts.com/margaritaville-beach-resort-hollywood-beach",
        "address": "1111 N Ocean Dr, Hollywood, FL 33019",
        "notes": "Oceanfront resort on Hollywood Beach.",
    },
    {
        "company_name": "Signia by Hilton Diplomat Beach Resort",
        "category": C.LODGING,
        "phone": "(954) 602-6000",
        "website": "https://www.hilton.com/en/hotels/flldhsa-signia-diplomat-beach-resort/",
        "address": "3555 S Ocean Dr, Hollywood, FL 33019",
        "notes": "Oceanfront convention hotel, formerly The Diplomat Beach Resort.",
    },
]

# Sentences added to listings that were already in the directory.
NOTE_ADDITIONS = {
    "Florida Power & Light (FPL)": "Also the power company for Sarasota and Hollywood.",
    "The Home Depot – Hollywood (#6310)": "Rental Center: (954) 924-2404.",
}


class Command(BaseCommand):
    help = "Add Sarasota and Hollywood, Florida vendors to Resources. Existing listings keep their edits."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="Show what would change without saving anything.")

    @transaction.atomic
    def handle(self, *args, **options):
        added = updated = 0
        for entry in RESOURCES:
            if Resource.objects.filter(company_name=entry["company_name"]).exists():
                continue
            resource = Resource(**entry)
            resource.full_clean()
            resource.save()
            added += 1
            self.stdout.write(f"Add: {resource.company_name}")
        for name, sentence in NOTE_ADDITIONS.items():
            for resource in Resource.objects.filter(company_name=name):
                if sentence not in resource.notes:
                    resource.notes = f"{resource.notes} {sentence}".strip()
                    resource.save()
                    updated += 1
                    self.stdout.write(f"Update: {name}")
        if options["dry_run"]:
            transaction.set_rollback(True)
            self.stdout.write(self.style.WARNING("Dry run: nothing was saved."))
        self.stdout.write(f"Resources: {added} added, {updated} updated.")
