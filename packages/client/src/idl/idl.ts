// scripts/sync-idl.mjs가 target/idl/lease_monitor.json에서 만든다. 손으로 고치지 않는다.
// anchor가 만든 그대로(snake_case)다. 코더는 convertIdlToCamelCase로 바꿔 쓴다(./index.ts).
export const RAW_IDL = {
  "address": "mq4CWMh5nD5MfBPtBN6HhDczE6FqxRfrR8hqG9sGM5d",
  "metadata": {
    "name": "lease_monitor",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Busan Voyage 스크러버 리스채권 토큰: 청약·리스료 입금·배당·유보(Reserve)"
  },
  "instructions": [
    {
      "name": "claim",
      "docs": [
        "투자자가 쌓인 배당을 받는다."
      ],
      "discriminator": [
        62,
        198,
        214,
        193,
        213,
        159,
        108,
        210
      ],
      "accounts": [
        {
          "name": "investor",
          "signer": true
        },
        {
          "name": "lease_asset",
          "writable": true
        },
        {
          "name": "investor_record",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  105,
                  110,
                  118,
                  101,
                  115,
                  116,
                  111,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "lease_asset"
              },
              {
                "kind": "account",
                "path": "investor"
              }
            ]
          }
        },
        {
          "name": "usdc_mint",
          "relations": [
            "lease_asset"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "relations": [
            "lease_asset"
          ]
        },
        {
          "name": "investor_usdc",
          "writable": true
        },
        {
          "name": "token_program",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "deposit_lease_payment",
      "docs": [
        "리스료 한 회차를 기록하고 정상/지연/미입금을 판정해 배당·유보로 나눈다. 운영자 서명."
      ],
      "discriminator": [
        193,
        13,
        107,
        142,
        194,
        126,
        183,
        8
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "lease_asset"
          ]
        },
        {
          "name": "lease_asset",
          "writable": true
        },
        {
          "name": "payment_round",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  111,
                  117,
                  110,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "lease_asset"
              },
              {
                "kind": "arg",
                "path": "round"
              }
            ]
          }
        },
        {
          "name": "usdc_mint",
          "relations": [
            "lease_asset"
          ]
        },
        {
          "name": "authority_usdc",
          "docs": [
            "운영자 USDC 계좌(리스료를 여기서 꺼낸다). 미입금 회차에서는 쓰지 않는다."
          ],
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "relations": [
            "lease_asset"
          ]
        },
        {
          "name": "reserve",
          "writable": true,
          "relations": [
            "lease_asset"
          ]
        },
        {
          "name": "token_program",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "system_program",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "round",
          "type": "u32"
        },
        {
          "name": "amount",
          "type": "u64"
        },
        {
          "name": "paid_at",
          "type": "i64"
        }
      ]
    },
    {
      "name": "init_lease_asset",
      "docs": [
        "리스 자산과 SBL 민트(Token-2022, 옮길 수 없음), 배당·유보 금고를 만든다. 운영자 서명."
      ],
      "discriminator": [
        237,
        107,
        180,
        242,
        27,
        46,
        52,
        215
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "lease_asset",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  101,
                  95,
                  97,
                  115,
                  115,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "authority"
              },
              {
                "kind": "arg",
                "path": "lease_id"
              }
            ]
          }
        },
        {
          "name": "usdc_mint",
          "docs": [
            "USDC 민트. SPL Token(클래식) 민트만 받는다(전송 수수료 같은 확장이 없어야 금고 계산이 맞다)."
          ]
        },
        {
          "name": "sbl_mint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  98,
                  108,
                  95,
                  109,
                  105,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "lease_asset"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "lease_asset"
              }
            ]
          }
        },
        {
          "name": "reserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "lease_asset"
              }
            ]
          }
        },
        {
          "name": "proceeds_account",
          "docs": [
            "청약 대금을 받을 운영자 USDC 계좌."
          ]
        },
        {
          "name": "token_program",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "token_2022_program",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        },
        {
          "name": "system_program",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "lease_id",
          "type": "u64"
        },
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "InitLeaseAssetParams"
            }
          }
        }
      ]
    },
    {
      "name": "register_investor",
      "docs": [
        "투자자 지갑을 화이트리스트에 올린다. 운영자 서명."
      ],
      "discriminator": [
        95,
        16,
        66,
        212,
        152,
        123,
        136,
        173
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "lease_asset"
          ]
        },
        {
          "name": "lease_asset"
        },
        {
          "name": "investor_record",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  105,
                  110,
                  118,
                  101,
                  115,
                  116,
                  111,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "lease_asset"
              },
              {
                "kind": "arg",
                "path": "investor"
              }
            ]
          }
        },
        {
          "name": "system_program",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "investor",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "release_reserve",
      "docs": [
        "정상 입금 N회 연속이거나 만기면 유보분을 배당으로 푼다. 누구나 부를 수 있다."
      ],
      "discriminator": [
        170,
        102,
        52,
        144,
        33,
        176,
        41,
        60
      ],
      "accounts": [
        {
          "name": "lease_asset",
          "writable": true
        },
        {
          "name": "usdc_mint",
          "relations": [
            "lease_asset"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "relations": [
            "lease_asset"
          ]
        },
        {
          "name": "reserve",
          "writable": true,
          "relations": [
            "lease_asset"
          ]
        },
        {
          "name": "token_program",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "subscribe",
      "docs": [
        "등록된 투자자가 USDC를 내고 SBL을 받는다. 첫 회차 기록 전에만."
      ],
      "discriminator": [
        254,
        28,
        191,
        138,
        156,
        179,
        183,
        53
      ],
      "accounts": [
        {
          "name": "investor",
          "writable": true,
          "signer": true
        },
        {
          "name": "lease_asset",
          "writable": true
        },
        {
          "name": "investor_record",
          "docs": [
            "화이트리스트. 등록되지 않은 지갑은 이 계정이 없어 거절된다(AccountNotInitialized)."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  105,
                  110,
                  118,
                  101,
                  115,
                  116,
                  111,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "lease_asset"
              },
              {
                "kind": "account",
                "path": "investor"
              }
            ]
          }
        },
        {
          "name": "usdc_mint",
          "relations": [
            "lease_asset"
          ]
        },
        {
          "name": "sbl_mint",
          "writable": true,
          "relations": [
            "lease_asset"
          ]
        },
        {
          "name": "investor_usdc",
          "writable": true
        },
        {
          "name": "investor_sbl",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "investor"
              },
              {
                "kind": "account",
                "path": "token_2022_program"
              },
              {
                "kind": "account",
                "path": "sbl_mint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "proceeds_account",
          "writable": true,
          "relations": [
            "lease_asset"
          ]
        },
        {
          "name": "token_program",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "token_2022_program",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        },
        {
          "name": "associated_token_program",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "system_program",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "token_amount",
          "type": "u64"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "InvestorRecord",
      "discriminator": [
        170,
        144,
        39,
        68,
        178,
        31,
        194,
        117
      ]
    },
    {
      "name": "LeaseAsset",
      "discriminator": [
        181,
        177,
        112,
        23,
        119,
        219,
        99,
        176
      ]
    },
    {
      "name": "PaymentRound",
      "discriminator": [
        76,
        181,
        44,
        9,
        213,
        147,
        84,
        14
      ]
    }
  ],
  "events": [
    {
      "name": "DividendClaimed",
      "discriminator": [
        32,
        47,
        71,
        8,
        176,
        235,
        196,
        216
      ]
    },
    {
      "name": "InvestorRegistered",
      "discriminator": [
        184,
        3,
        160,
        94,
        174,
        76,
        24,
        185
      ]
    },
    {
      "name": "LeaseAssetInitialized",
      "discriminator": [
        60,
        72,
        28,
        26,
        50,
        128,
        33,
        76
      ]
    },
    {
      "name": "LeasePaymentDeposited",
      "discriminator": [
        10,
        14,
        98,
        14,
        183,
        151,
        216,
        227
      ]
    },
    {
      "name": "ReserveReleased",
      "discriminator": [
        155,
        224,
        78,
        183,
        56,
        98,
        13,
        147
      ]
    },
    {
      "name": "Subscribed",
      "discriminator": [
        135,
        59,
        105,
        76,
        190,
        236,
        138,
        228
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "VesselNameTooLong",
      "msg": "Vessel name is longer than 32 bytes"
    },
    {
      "code": 6001,
      "name": "InvalidLeaseParams",
      "msg": "Lease parameters are invalid (price, supply, period and rounds must be positive)"
    },
    {
      "code": 6002,
      "name": "ZeroAmount",
      "msg": "Amount must be greater than zero"
    },
    {
      "code": 6003,
      "name": "SubscriptionClosed",
      "msg": "Subscription is closed once the first lease round has been recorded"
    },
    {
      "code": 6004,
      "name": "ExceedsMaxSupply",
      "msg": "Subscription would exceed the offering size"
    },
    {
      "code": 6005,
      "name": "RoundOutOfOrder",
      "msg": "Rounds must be recorded in order"
    },
    {
      "code": 6006,
      "name": "LeaseTermEnded",
      "msg": "All rounds of the lease term are already recorded"
    },
    {
      "code": 6007,
      "name": "NoTokensSold",
      "msg": "No SBL tokens have been sold yet"
    },
    {
      "code": 6008,
      "name": "PaidAtInFuture",
      "msg": "paid_at cannot be in the future"
    },
    {
      "code": 6009,
      "name": "MissedTooEarly",
      "msg": "A round can be marked missed only after its due date plus the grace period"
    },
    {
      "code": 6010,
      "name": "NothingToClaim",
      "msg": "Nothing to claim"
    },
    {
      "code": 6011,
      "name": "ReleaseConditionNotMet",
      "msg": "Reserve can be released only after the required consecutive normal rounds or at lease maturity"
    },
    {
      "code": 6012,
      "name": "NothingToRelease",
      "msg": "Reserve is empty"
    },
    {
      "code": 6013,
      "name": "MathOverflow",
      "msg": "Arithmetic overflow"
    }
  ],
  "types": [
    {
      "name": "DividendClaimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease_asset",
            "type": "pubkey"
          },
          {
            "name": "investor",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "claimed_through_round",
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "InitLeaseAssetParams",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vessel_name",
            "type": "string"
          },
          {
            "name": "vessel_imo",
            "type": "u32"
          },
          {
            "name": "unit_price",
            "docs": [
              "SBL 1개 가격(USDC 기본 단위)."
            ],
            "type": "u64"
          },
          {
            "name": "max_supply",
            "docs": [
              "모집 한도(SBL 개수)."
            ],
            "type": "u64"
          },
          {
            "name": "first_due_ts",
            "docs": [
              "0회차 마감일(유닉스 초)."
            ],
            "type": "i64"
          },
          {
            "name": "period_secs",
            "docs": [
              "회차 간격(초)."
            ],
            "type": "i64"
          },
          {
            "name": "total_rounds",
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "InvestorRecord",
      "docs": [
        "화이트리스트에 오른 투자자 한 명(리스 자산별).",
        "PDA: [INVESTOR_SEED, lease_asset, investor]"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease_asset",
            "type": "pubkey"
          },
          {
            "name": "investor",
            "type": "pubkey"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "registered_at",
            "type": "i64"
          },
          {
            "name": "tokens",
            "docs": [
              "보유 SBL 개수(청약으로만 늘어난다. 토큰은 옮길 수 없다)."
            ],
            "type": "u64"
          },
          {
            "name": "total_subscribed_usdc",
            "docs": [
              "누적 청약 금액(USDC 기본 단위). 연 한도 표시용."
            ],
            "type": "u64"
          },
          {
            "name": "total_claimed",
            "docs": [
              "지금까지 claim한 USDC."
            ],
            "type": "u64"
          },
          {
            "name": "claimed_through_round",
            "docs": [
              "마지막 claim 때까지 기록된 회차 수. 이 번호 앞 회차의 배당은 받아 갔다."
            ],
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "InvestorRegistered",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease_asset",
            "type": "pubkey"
          },
          {
            "name": "investor",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "LeaseAsset",
      "docs": [
        "리스 자산 하나(선박 한 척의 스크러버 리스채권). 운영자(DB증권 역할)가 만든다.",
        "PDA: [LEASE_ASSET_SEED, authority, lease_id(le u64)]"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "docs": [
              "운영자. 투자자 등록과 리스료 입금을 한다."
            ],
            "type": "pubkey"
          },
          {
            "name": "lease_id",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "vessel_name",
            "type": "string"
          },
          {
            "name": "vessel_imo",
            "type": "u32"
          },
          {
            "name": "usdc_mint",
            "docs": [
              "청약·배당에 쓰는 USDC(SPL Token) 민트."
            ],
            "type": "pubkey"
          },
          {
            "name": "sbl_mint",
            "docs": [
              "SBL 토큰(Token-2022, NonTransferable) 민트. PDA [SBL_MINT_SEED, lease_asset]."
            ],
            "type": "pubkey"
          },
          {
            "name": "vault",
            "docs": [
              "배당 금고(USDC). PDA [VAULT_SEED, lease_asset]. 투자자가 claim으로 받아 간다."
            ],
            "type": "pubkey"
          },
          {
            "name": "reserve",
            "docs": [
              "유보 금고(USDC). PDA [RESERVE_SEED, lease_asset]."
            ],
            "type": "pubkey"
          },
          {
            "name": "proceeds_account",
            "docs": [
              "청약 대금을 받는 운영자 USDC 계좌."
            ],
            "type": "pubkey"
          },
          {
            "name": "unit_price",
            "docs": [
              "SBL 1개 가격(USDC 기본 단위)."
            ],
            "type": "u64"
          },
          {
            "name": "max_supply",
            "docs": [
              "모집 한도(SBL 개수)."
            ],
            "type": "u64"
          },
          {
            "name": "tokens_sold",
            "type": "u64"
          },
          {
            "name": "first_due_ts",
            "type": "i64"
          },
          {
            "name": "period_secs",
            "type": "i64"
          },
          {
            "name": "total_rounds",
            "type": "u32"
          },
          {
            "name": "late_grace_period_secs",
            "type": "i64"
          },
          {
            "name": "late_reserve_bps",
            "type": "u16"
          },
          {
            "name": "release_after_normal_rounds",
            "type": "u32"
          },
          {
            "name": "next_round",
            "docs": [
              "다음에 기록할 회차 번호(= 기록된 회차 수). 0이 아니면 청약이 닫힌다."
            ],
            "type": "u32"
          },
          {
            "name": "consecutive_normal",
            "docs": [
              "마지막으로 이어진 정상 입금 횟수. 지연·미입금이면 0으로 돌아간다."
            ],
            "type": "u32"
          },
          {
            "name": "acc_dividend_per_token",
            "docs": [
              "SBL 1개당 누적 배당(USDC 기본 단위 × ACC_PRECISION). 풀린 Reserve도 여기에 더한다."
            ],
            "type": "u128"
          },
          {
            "name": "reserve_balance",
            "docs": [
              "유보 금고에 쌓여 아직 풀리지 않은 금액."
            ],
            "type": "u64"
          },
          {
            "name": "total_subscribed_usdc",
            "type": "u64"
          },
          {
            "name": "total_deposited",
            "type": "u64"
          },
          {
            "name": "total_to_dividend",
            "type": "u64"
          },
          {
            "name": "total_to_reserve",
            "type": "u64"
          },
          {
            "name": "total_reserve_released",
            "type": "u64"
          },
          {
            "name": "total_claimed",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "LeaseAssetInitialized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease_asset",
            "type": "pubkey"
          },
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "sbl_mint",
            "type": "pubkey"
          },
          {
            "name": "usdc_mint",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "LeasePaymentDeposited",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease_asset",
            "type": "pubkey"
          },
          {
            "name": "round",
            "type": "u32"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "RoundStatus"
              }
            }
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "to_dividend",
            "type": "u64"
          },
          {
            "name": "to_reserve",
            "type": "u64"
          },
          {
            "name": "consecutive_normal",
            "type": "u32"
          },
          {
            "name": "reserve_balance",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "PaymentRound",
      "docs": [
        "리스료 회차 하나의 기록. 회차마다 PDA라 화면이 이 주소로 tx를 찾는다.",
        "PDA: [ROUND_SEED, lease_asset, round(le u32)]"
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease_asset",
            "type": "pubkey"
          },
          {
            "name": "round",
            "type": "u32"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "RoundStatus"
              }
            }
          },
          {
            "name": "due_ts",
            "type": "i64"
          },
          {
            "name": "paid_at",
            "docs": [
              "선사가 운영자 계좌에 낸 시각(운영자가 기록). 미입금이면 0."
            ],
            "type": "i64"
          },
          {
            "name": "recorded_at",
            "docs": [
              "이 회차를 온체인에 기록한 시각(블록 시계)."
            ],
            "type": "i64"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "to_dividend",
            "type": "u64"
          },
          {
            "name": "to_reserve",
            "type": "u64"
          },
          {
            "name": "consecutive_normal",
            "docs": [
              "이 회차를 기록한 뒤의 연속 정상 입금 횟수."
            ],
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "ReserveReleased",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease_asset",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "consecutive_normal",
            "type": "u32"
          },
          {
            "name": "term_ended",
            "docs": [
              "만기라서 풀렸는지(연속 정상 조건 대신)."
            ],
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "RoundStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "Normal"
          },
          {
            "name": "Late"
          },
          {
            "name": "Missed"
          }
        ]
      }
    },
    {
      "name": "Subscribed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease_asset",
            "type": "pubkey"
          },
          {
            "name": "investor",
            "type": "pubkey"
          },
          {
            "name": "token_amount",
            "type": "u64"
          },
          {
            "name": "usdc_paid",
            "type": "u64"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "INVESTOR_SEED",
      "type": "bytes",
      "value": "[105, 110, 118, 101, 115, 116, 111, 114]"
    },
    {
      "name": "LATE_GRACE_PERIOD_SECS",
      "docs": [
        "회차 마감일 뒤 이 시간(초)을 넘겨 입금되면 「지연」이다. 7일."
      ],
      "type": "i64",
      "value": "604800"
    },
    {
      "name": "LATE_RESERVE_BPS",
      "docs": [
        "지연 회차에서 Reserve로 유보하는 비율(bp). 3000 = 30%, 즉시 배당 70%."
      ],
      "type": "u16",
      "value": "3000"
    },
    {
      "name": "LEASE_ASSET_SEED",
      "type": "bytes",
      "value": "[108, 101, 97, 115, 101, 95, 97, 115, 115, 101, 116]"
    },
    {
      "name": "RELEASE_AFTER_NORMAL_ROUNDS",
      "docs": [
        "이 횟수만큼 정상 입금이 이어지면 누구나 release_reserve를 부를 수 있다."
      ],
      "type": "u32",
      "value": "2"
    },
    {
      "name": "RESERVE_SEED",
      "type": "bytes",
      "value": "[114, 101, 115, 101, 114, 118, 101]"
    },
    {
      "name": "ROUND_SEED",
      "type": "bytes",
      "value": "[114, 111, 117, 110, 100]"
    },
    {
      "name": "SBL_DECIMALS",
      "docs": [
        "SBL 토큰 소수 자릿수. 0이면 토큰 1개가 리스채권 한 단위다(가격은 USDC 기본 단위)."
      ],
      "type": "u8",
      "value": "0"
    },
    {
      "name": "SBL_MINT_SEED",
      "type": "bytes",
      "value": "[115, 98, 108, 95, 109, 105, 110, 116]"
    },
    {
      "name": "VAULT_SEED",
      "type": "bytes",
      "value": "[118, 97, 117, 108, 116]"
    }
  ]
};
