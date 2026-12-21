"""Reviewed source-field IDs. Never infer continuation or representative rows by proximity."""

CATALOG_FIELDS = {
    "preventive-131-2026": {"m_p0_012": "patient.reporting_years"},
    "088-2022": {
        "auto_p0_110_463": "clinic.address",
        "auto_p0_311_551": "clinic.ogrn",
        "manual_p1_2342_3366": "patient.birth_day",
        "manual_p1_2516_3366": "patient.birth_month_word",
        "manual_p1_3267_3366": "patient.birth_year",
        "manual_p1_711_3596": "patient.age",
        "auto_p2_478_274": "patient.residence.region",
        "auto_p2_234_297": "patient.residence.district",
        "auto_p2_505_320": "patient.residence.city",
        "auto_p2_235_343": "patient.residence.street",
        "auto_p2_393_366": "patient.residence.house_unit",
        "auto_p2_264_389": "patient.residence.apartment",
        "auto_p2_388_1205": "patient.phone",
        "manual_p2_978_6383": "patient.snils1",
        "manual_p2_1346_6383": "patient.snils2",
        "manual_p2_1824_6383": "patient.snils3",
        "manual_p2_2184_6383": "patient.snils4",
        "auto_p6_110_1356": "history",
        "auto_p9_110_462": "complaints"
    },
    "legacy-095": {
        "auto_p0_59_206": "clinic.name",
        "auto_p0_279_679": "patient.full_name"
    },
    "legacy-095-talon": {
        "auto_p0_900_206": "clinic.name",
        "manual_issuer": "clinic.name",
        "auto_p0_277_434": "patient.full_name",
        "auto_p0_1121_679": "patient.full_name",
        "auto_p0_901_749": "patient.birth_date"
    },
    "legacy-082": {
        "auto_p0_199_259": "clinic.name",
        "auto_p0_475_348": "patient.full_name",
        "auto_p0_295_393": "patient.years",
        "auto_p0_547_552": "patient.address",
        "auto_p0_199_897": "clinic.name",
        "auto_p0_319_1011": "patient.full_name",
        "auto_p0_199_1056": "patient.years",
        "auto_p0_523_1215": "patient.full_name"
    },
    "legacy-084": {
        "auto_p0_221_199": "clinic.name",
        "auto_p0_629_335": "patient.full_name"
    },
    "legacy-086": {
        "auto_p0_320_461": "patient.full_name",
        "auto_p0_305_501": "patient.birth_day",
        "auto_p0_441_501": "patient.birth_month_word",
        "auto_p0_685_501": "patient.birth_year"
    },
    "legacy-001-gs": {
        "auto_p0_400_839": "patient.full_name",
        "auto_p0_413_951": "patient.sex_word"
    },
    "legacy-027": {
        "auto_p0_70_87": "clinic.name",
        "auto_p0_193_614": "patient.address",
        "auto_p0_1110_75": "history"
    },
    "legacy-063": {
        "auto_p0_409_69": "clinic.name",
        "auto_p0_278_237": "patient.full_name",
        "auto_p0_203_263": "patient.birth_date",
        "auto_p0_749_263": "patient.residence.city",
        "auto_p0_113_288": "patient.residence.street",
        "auto_p0_603_288": "patient.residence.house",
        "auto_p0_787_288": "patient.residence.building",
        "auto_p0_980_288": "patient.residence.apartment"
    },
    "legacy-063-double": {
        "manual_p0_592_230": "clinic.name",
        "auto_p0_340_237": "patient.full_name",
        "auto_p0_266_263": "patient.birth_date",
        "auto_p0_811_263": "patient.residence.city",
        "auto_p0_175_288": "patient.residence.street",
        "auto_p0_665_288": "patient.residence.house",
        "auto_p0_849_288": "patient.residence.building",
        "auto_p0_1042_288": "patient.residence.apartment",
        "manual_p0_592_4653": "clinic.name",
        "auto_p0_340_1122": "patient.full_name",
        "auto_p0_266_1147": "patient.birth_date",
        "auto_p0_811_1147": "patient.residence.city",
        "auto_p0_175_1173": "patient.residence.street",
        "auto_p0_665_1173": "patient.residence.house",
        "auto_p0_849_1173": "patient.residence.building",
        "auto_p0_1042_1173": "patient.residence.apartment"
    },
    "district-passport-pediatric": {
        "man_p0_79_342": "clinic.name",
        "man_p0_79_361": "clinic.address",
        "man_p0_79_379": "clinic.ogrn"
    },
    "district-passport-therapeutic": {
        "man_p0_68_353": "clinic.name",
        "man_p0_68_372": "clinic.address",
        "man_p0_68_391": "clinic.ogrn"
    },
    "research-20261114-child-check-05762b88": {
        "auto_p0_682_1136": "patient.address"
    },
    "research-20261114-infection-5f18747d": {
        "auto_p0_59_225": "clinic.name",
        "auto_p0_546_563": "patient.sex_word"
    },
    "research-20261114-oncology-ea325dfe": {
        "auto_p0_797_346": "clinic.contact",
        "auto_p0_650_508": "patient.residence.region",
        "auto_p0_960_508": "patient.residence.district",
        "auto_p0_344_534": "patient.residence.city",
        "auto_p0_655_534": "patient.residence.street",
        "auto_p0_967_534": "patient.residence.house",
        "auto_p0_1081_534": "patient.residence.apartment",
        "auto_p0_584_559": "patient.phone"
    },
    "research-20261114-st1-a6ff7dec": {
        "sex": "patient.sex_letter",
        "auto_p0_463_259": "patient.residence.region",
        "auto_p0_554_287": "patient.residence.city",
        "auto_p0_457_314": "patient.residence.street",
        "auto_p0_840_314": "patient.residence.house",
        "auto_p0_944_314": "patient.residence.building",
        "auto_p0_1040_314": "patient.residence.apartment",
        "auto_p0_1040_369": "patient.oms",
        "auto_p0_568_424": "patient.insurer"
    },
    "research-20261114-mb1-1c523c30": {
        "sex": "patient.sex_letter",
        "auto_p0_463_259": "patient.residence.region",
        "auto_p0_554_287": "patient.residence.city",
        "auto_p0_457_314": "patient.residence.street",
        "auto_p0_840_314": "patient.residence.house",
        "auto_p0_944_314": "patient.residence.building",
        "auto_p0_1040_314": "patient.residence.apartment",
        "auto_p0_1040_369": "patient.oms",
        "auto_p0_568_424": "patient.insurer"
    },
    "research-20261114-pcr-1e86ebdd": {
        "sex": "patient.sex_letter",
        "auto_p0_463_259": "patient.residence.region",
        "auto_p0_554_287": "patient.residence.city",
        "auto_p0_457_314": "patient.residence.street",
        "auto_p0_840_314": "patient.residence.house",
        "auto_p0_944_314": "patient.residence.building",
        "auto_p0_1040_314": "patient.residence.apartment",
        "auto_p0_1040_369": "patient.oms",
        "auto_p0_568_424": "patient.insurer"
    },
    "tomsk-flow": {
        "m_p0_014": "patient.female",
        "m_p0_015": "patient.male"
    },
    "tomsk-ige": {
        "m_p0_061": "patient.female",
        "m_p0_062": "patient.male"
    },
    "krd-st2": {
        "m_p0_006": "patient.sex_letter",
        "m_p0_009": "patient.residence.region",
        "m_p0_010": "patient.residence.city",
        "m_p0_011": "patient.residence.street",
        "m_p0_012": "patient.residence.house",
        "m_p0_013": "patient.residence.building",
        "m_p0_014": "patient.residence.apartment",
        "m_p0_017": "patient.oms",
        "m_p0_019": "patient.insurer"
    },
    "krd-im1": {
        "m_p0_006": "patient.sex_letter",
        "m_p0_009": "patient.residence.region",
        "m_p0_010": "patient.residence.city",
        "m_p0_011": "patient.residence.street",
        "m_p0_012": "patient.residence.house",
        "m_p0_013": "patient.residence.building",
        "m_p0_014": "patient.residence.apartment",
        "m_p0_017": "patient.oms",
        "m_p0_019": "patient.insurer"
    },
    "krd-pcrn": {
        "m_p0_006": "patient.sex_letter",
        "m_p0_009": "patient.residence.region",
        "m_p0_010": "patient.residence.city",
        "m_p0_011": "patient.residence.street",
        "m_p0_012": "patient.residence.house",
        "m_p0_013": "patient.residence.building",
        "m_p0_014": "patient.residence.apartment",
        "m_p0_017": "patient.oms",
        "m_p0_019": "patient.insurer"
    },
    "krd-g2": {
        "m_p0_006": "patient.sex_letter",
        "m_p0_009": "patient.residence.region",
        "m_p0_010": "patient.residence.city",
        "m_p0_011": "patient.residence.street",
        "m_p0_012": "patient.residence.house",
        "m_p0_013": "patient.residence.building",
        "m_p0_014": "patient.residence.apartment",
        "m_p0_017": "patient.oms",
        "m_p0_019": "patient.insurer"
    },
    "path-referral-014": {
        "m_p0_011": "patient.address",
        "m_p0_013": "patient.phone",
        "m_p0_021": "research"
    },
    "path-report-014-1": {
        "m_p0_011": "patient.address",
        "m_p0_012": "patient.phone"
    },
    "free-attendance-286n": {
        "content0": "visit.date",
        "content1": "clinic.name"
    },
    "free-findings-286n": {
        "content1": "research"
    },
    "free-conclusion-286n": {
        "content1": "research"
    },
    "local-endo-ref-206n": {
        "s_p0_05": "clinical_summary",
        "s_p1_04": "patient.phone"
    },
    "local-us-557n": {
        "s_p0_06": "clinical_summary"
    },
    "radiology-359n": {
        "m_p0_005": "patient.sex_letter",
        "m_p0_006": "patient.birth_slash",
        "m_p0_009": "complaints"
    },
    "rx-107-1-2021": {
        "m_p0_008": "patient.initials"
    },
    "079-2025": {
        "auto_p0_131_761": "patient.residence.region",
        "auto_p0_743_797": "patient.residence.city",
        "auto_p0_235_826": "patient.residence.street",
        "auto_p0_741_829": "patient.residence.house",
        "auto_p0_1063_831": "patient.residence.building",
        "auto_p0_244_857": "patient.residence.apartment",
        "auto_p0_386_859": "patient.phone",
        "auto_p0_130_923": "patient.stay.region",
        "auto_p0_1062_993": "patient.stay.building"
    },
    "consent-1051": {
        "auto_p0_139_843": "clinic.name"
    }
}

SIGNER_FIELDS = {
    "consent-1051": {
        "patient": {
            "auto_p0_207_203": "patient.full_name",
            "manual_issuer_dob_day": "patient.birth_day",
            "manual_issuer_dob_month": "patient.birth_month_word",
            "auto_p0_629_257": "patient.birth_year",
            "auto_p0_116_309": "patient.address"
        },
        "representative": {
            "auto_p0_262_416": "patient.full_name",
            "manual_patient_dob_day": "patient.birth_day",
            "manual_patient_dob_month_year": "patient.birth_month_year"
        }
    },
    "refusal-1051": {
        "patient": {
            "manual_issuer": "patient.full_name",
            "manual_issuer_dob_day": "patient.birth_day",
            "manual_issuer_dob_other": "patient.birth_month_year"
        },
        "representative": {
            "manual_patient": "patient.full_name",
            "manual_patient_dob_day": "patient.birth_day",
            "manual_patient_dob_other": "patient.birth_month_year"
        }
    },
    "kalmykia-consent": {
        "patient": {
            "auto_p0_222_337": "patient.full_name",
            "man_p0_117_274": "patient.birth_day",
            "auto_p0_225_406": "patient.birth_month_word",
            "auto_p0_379_406": "patient.birth_year",
            "auto_p0_173_452": "patient.address"
        },
        "representative": {
            "auto_p0_288_544": "patient.full_name",
            "man_p0_117_414": "patient.birth_day",
            "auto_p0_225_613": "patient.birth_month_word",
            "auto_p0_379_613": "patient.birth_year"
        }
    },
    "kalmykia-refusal": {
        "patient": {
            "auto_p0_222_499": "patient.full_name",
            "man_p0_391_337": "patient.birth_day",
            "auto_p0_627_499": "patient.birth_month_year"
        },
        "representative": {
            "auto_p0_288_638": "patient.full_name",
            "man_p0_410_430": "patient.birth_day",
            "auto_p0_654_638": "patient.birth_month_year"
        }
    },
    "kalmykia-anesthesia-consent": {
        "patient": {
            "auto_p0_197_389": "patient.full_name",
            "auto_p0_173_434": "patient.birth_year"
        },
        "representative": {
            "auto_p0_435_524": "patient.full_name",
            "auto_p0_759_524": "patient.birth_year"
        }
    },
    "spb-patient-data": {
        "patient": {
            "auto_p0_332_329": "patient.full_name",
            "man_p0_117_240": "patient.birth_year",
            "auto_p0_173_384": "patient.address"
        },
        "representative": {}
    }
}

REVIEW_GROUPS = {
    "088-2022": [["manual_p2_978_6383","manual_p2_1346_6383","manual_p2_1824_6383","manual_p2_2184_6383"]],
    "legacy-026": [["auto_p0_654_947","auto_p0_88_974"]],
    "path-referral-014": [["m_p0_011","m_p0_012"]],
}

WRITING_LINES = {
    "088-2022": [
        [
            "auto_p6_110_1356",
            "auto_p6_110_1401",
            "auto_p6_110_1445",
            "auto_p7_110_240",
            "auto_p7_110_285",
            "auto_p7_110_329",
            "auto_p7_110_373",
            "auto_p7_110_418",
            "auto_p7_110_462",
            "auto_p7_110_507"
        ],
        [
            "auto_p9_110_462",
            "auto_p9_110_549",
            "auto_p9_110_594",
            "auto_p9_110_638",
            "auto_p9_110_682",
            "auto_p9_110_727"
        ]
    ],
    "072-2025": [
        [
            "auto_p1_181_126",
            "auto_p1_106_149"
        ],
        [
            "auto_p1_106_195",
            "auto_p1_106_219"
        ],
        [
            "cur_p1_169_190",
            "auto_p1_106_288",
            "auto_p1_106_311",
            "auto_p1_105_334",
            "auto_p1_105_357",
            "auto_p1_105_380",
            "auto_p1_105_403",
            "auto_p1_105_427",
            "auto_p1_105_450"
        ]
    ],
    "076-2025": [
        [
            "auto_p1_181_129",
            "auto_p1_106_152"
        ],
        [
            "auto_p1_106_198",
            "auto_p1_103_223",
            "cur_p1_73_175"
        ],
        [
            "cur_p1_169_370",
            "auto_p1_104_541",
            "auto_p1_104_564"
        ]
    ],
    "025-2025": [
        [
            "auto_p1_188_977",
            "auto_p1_99_999",
            "auto_p1_99_1022"
        ],
        [
            "auto_p1_372_1046",
            "auto_p1_99_1068",
            "auto_p1_99_1091",
            "auto_p1_99_1114"
        ]
    ]
}
