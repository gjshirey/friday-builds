#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "JamCharacter.generated.h"

UCLASS()
class FRIDAYJAMGAME_API AJamCharacter : public ACharacter
{
    GENERATED_BODY()

public:
    AJamCharacter();

    UPROPERTY(Replicated, BlueprintReadOnly, Category = "FridayBuilds|Player")
    FString DisplayName;

    UFUNCTION(Server, Reliable, BlueprintCallable, Category = "FridayBuilds|Player")
    void ServerSetDisplayName(const FString& NewName);

protected:
    virtual void GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& OutLifetimeProps) const override;
};
