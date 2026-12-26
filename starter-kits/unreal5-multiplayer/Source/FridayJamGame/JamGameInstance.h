#pragma once

#include "CoreMinimal.h"
#include "Engine/GameInstance.h"
#include "JamGameInstance.generated.h"

/**
 * Blueprint-ready multiplayer GameInstance for Friday Builds jams.
 * Supports one-click Listen Server hosting and Direct IP / LAN / Tailscale joining.
 */
UCLASS()
class FRIDAYJAMGAME_API UJamGameInstance : public UGameInstance
{
    GENERATED_BODY()

public:
    /** Open a map as a Listen Server (default UDP port 7777). */
    UFUNCTION(BlueprintCallable, Category = "FridayBuilds|Multiplayer")
    void HostListenServer(const FString& MapPath, int32 Port = 7777);

    /** Connect the local player to a host IP address (e.g. "127.0.0.1" or a Tailscale IP). */
    UFUNCTION(BlueprintCallable, Category = "FridayBuilds|Multiplayer")
    void JoinByIPAddress(const FString& Address, int32 Port = 7777);

    /** Server-only seamless travel from lobby to gameplay map. */
    UFUNCTION(BlueprintCallable, Category = "FridayBuilds|Multiplayer")
    void TravelToMap(const FString& MapPath);

    /** Call from your Title Menu Blueprint on BeginPlay to auto-join when launched from a Friday Builds Live Lobby. */
    UFUNCTION(BlueprintCallable, Category = "FridayBuilds|Multiplayer")
    bool TryAutoConnectFromLauncher(const FString& DefaultHostMap);
};
